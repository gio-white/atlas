//! Whole deliveries, keys, and Health files, through the routes.

use std::io::{Cursor, Write};
use std::sync::Arc;

use axum::body::{Body, to_bytes};
use axum::http::Request as HttpRequest;
use tower::ServiceExt;
use zip::ZipWriter;
use zip::write::SimpleFileOptions;

use super::*;
use crate::app::App;
use crate::settings::Settings;
use crate::web;

/// Noon in Rome on 23 December 2026.
const NOON: &str = "2026-12-23T11:00:00Z";
const DELIVERY_FILE: &[u8] = include_bytes!("../../tests/phone/delivery.json");

struct Phone {
    app: Arc<App>,
    key: String,
}

fn at(now: &str) -> Clock {
    Clock(Instant::parse(now))
}

impl Phone {
    fn new() -> Self {
        let zone = |name: &str| (name == "ATLAS_TZ").then(|| "Europe/Rome".to_owned());
        let settings = Settings::from(zone).unwrap();
        let db = crate::db::open_in_memory(&settings.zone, at(NOON)).unwrap();
        let mut phone = Self {
            app: Arc::new(App::new(db, settings)),
            key: String::new(),
        };
        let (status, made) = phone.ask("POST /phone/keys", r#"{"name": " My iPhone "}"#);
        assert_eq!((status, &made["name"]), (201, &"My iPhone".into()));
        phone.key = made["key"].as_str().unwrap().to_owned();
        phone
    }

    fn ask(&self, ask: &str, body: impl Into<Vec<u8>>) -> (u16, Value) {
        self.ask_at(NOON, &format!("Bearer {}", self.key), ask, body)
    }

    fn ask_at(
        &self,
        now: &str,
        authorization: &str,
        ask: &str,
        body: impl Into<Vec<u8>>,
    ) -> (u16, Value) {
        let (method, address) = ask.split_once(' ').unwrap();
        let request = HttpRequest::builder()
            .method(method)
            .uri(address)
            .header("host", "localhost")
            .header("x-atlas-now", now)
            .header("authorization", authorization)
            .body(Body::from(body.into()))
            .unwrap();
        let router = web::router(self.app.clone(), crate::routes(), None);
        let runtime = tokio::runtime::Runtime::new().unwrap();
        runtime.block_on(async {
            let answer = router.oneshot(request).await.unwrap();
            let status = answer.status().as_u16();
            let bytes = to_bytes(answer.into_body(), usize::MAX).await.unwrap();
            (status, serde_json::from_slice(&bytes).unwrap_or_default())
        })
    }

    fn sent(&self, body: impl Into<Vec<u8>>) -> Value {
        let (status, answer) = self.ask("POST /phone/deliveries", body);
        assert_eq!(status, 200, "{answer}");
        answer
    }

    /// Sends one section.
    fn send(&self, section: &str, records: Value) -> Value {
        self.sent(object!({"format": 1, section: records}).to_string())
    }

    fn get(&self, address: &str) -> Value {
        self.ask(&format!("GET {address}"), "").1
    }

    fn all<T: Table>(&self) -> Vec<T> {
        self.app
            .store(at(NOON), |store| store.rows("ORDER BY id", []))
            .unwrap()
    }

    /// Minutes by app on a day.
    fn minutes(&self, day: &str) -> Vec<(String, f64)> {
        let sql = "SELECT a.name, s.minutes FROM screen_session s
                   JOIN screen_app a ON a.id = s.app_id WHERE s.occurred_on = ? ORDER BY s.id";
        self.app
            .store(at(NOON), |store| {
                store.query(sql, [day], |row| Ok((row.get(0)?, row.get(1)?)))
            })
            .unwrap()
    }

    fn through(&self) -> String {
        let devices: Vec<ScreenDevice> = self.all();
        devices[0].complete_through.unwrap().to_string()
    }
}

fn core(start: &str, end: &str) -> Value {
    object!({"stage": "Core", "start": start, "end": end, "device": "Watch"})
}

fn nothing_new(counts: &Value) -> bool {
    let counts = counts.as_object().unwrap();
    counts.values().all(|count| *count == 0)
}

fn named(apps: &[(&str, f64)]) -> Vec<(String, f64)> {
    let apps = apps.iter();
    apps.map(|(name, minutes)| ((*name).to_owned(), *minutes))
        .collect()
}

#[test]
fn a_whole_delivery() {
    let phone = Phone::new();
    let answer = phone.sent(DELIVERY_FILE);
    assert_eq!(answer["problems"], object!([]));
    assert_eq!(
        answer["counts"],
        object!({"nights": 1, "figures": 2, "workouts": 1, "screen_days": 2})
    );
    let night = &phone.get("/sleep/view?as_of=2026-12-23")["night"];
    assert_eq!(night["bed_offset"], -30.0);
    assert_eq!(night["wake_offset"], 420.0);
    assert_eq!(
        night["stages"],
        object!({"awake": 10.0, "rem": 290.0, "light": 90.0, "deep": 60.0})
    );
    let nights: Vec<SleepSession> = phone.all();
    assert_eq!(nights[0].device.as_deref(), Some("Apple Watch"));
    let workouts: Vec<HealthWorkout> = phone.all();
    assert_eq!(workouts[0].distance_km, Some(7.2));
    let apps = named(&[("YouTube", 65.0), ("Safari", 54.0)]);
    assert_eq!(phone.minutes("2026-12-22"), apps);
    let screen = phone.get("/screen/dashboard?as_of=2026-12-23");
    assert_eq!(screen["total"], 131.0);

    let status = phone.get("/phone");
    assert_eq!(status["last_delivery"]["sender"], "Shortcut");
    assert_eq!(status["figures"][1]["latest_value"], 71.4);
    assert_eq!(
        (&status["nights"], &status["screen_days"]),
        (&1.into(), &2.into())
    );

    let before = phone.get("/export");
    assert!(nothing_new(&phone.sent(DELIVERY_FILE)["counts"]));
    assert_eq!(phone.get("/export"), before);
}

#[test]
fn a_delivery_needs_the_key() {
    let phone = Phone::new();
    let send = |authorization: &str| {
        let ask = "POST /phone/deliveries";
        phone.ask_at(NOON, authorization, ask, DELIVERY_FILE).0
    };
    for wrong in ["", "Bearer nope", "Bearer ", "Basic nope", &phone.key] {
        assert_eq!(send(wrong), 401, "{wrong}");
    }
    assert_eq!(phone.get("/phone")["keys"][0]["last_used_at"], Value::Null);
    assert_eq!(send(&format!("bearer {}", phone.key)), 200);
    let key = &phone.get("/phone")["keys"][0];
    assert_eq!(key["last_used_at"], NOON);
    assert!(key.get("key").is_none());
    let stored: Vec<PhoneKey> = phone.all();
    assert_ne!(stored[0].key_hash, phone.key);
    assert!(!phone.get("/export").to_string().contains(&phone.key));

    assert_eq!(phone.ask("DELETE /phone/keys/1", "").0, 204);
    assert_eq!(phone.ask("DELETE /phone/keys/1", "").0, 404);
    assert_eq!(send(&format!("Bearer {}", phone.key)), 401);
    for name in ["", "   ", &"x".repeat(61)] {
        let body = object!({"name": name}).to_string();
        assert!(phone.ask("POST /phone/keys", body).0 >= 400, "{name}");
    }
}

#[test]
fn what_is_not_a_delivery_is_refused() {
    let phone = Phone::new();
    for body in [&b""[..], b"[]", b"\xff", b"{", b"{}", b"{\"format\": 2}"] {
        assert_eq!(phone.ask("POST /phone/deliveries", body).0, 400);
    }
    let large = vec![b' '; DELIVERY.most + 1];
    assert_eq!(phone.ask("POST /phone/deliveries", large).0, 413);
    assert_eq!(phone.get("/phone")["last_delivery"], Value::Null);
}

#[test]
fn a_bad_record_is_named_and_the_rest_is_kept() {
    let phone = Phone::new();
    let body = object!({
        "format": 1,
        "sleep": [
            {"stage": "Principale", "start": "2026-12-23T00:00Z", "end": "2026-12-23T01:00Z"},
            core("2026-12-23T01:00Z", "2026-12-23T00:00Z"),
            core("2026-12-23T00:00Z", "2026-12-23T05:00Z"),
            "nonsense",
        ],
        "days": [{"kind": "steps", "day": "2027-05-01", "value": 1}, {"kind": "mood"}],
        "workouts": "",
        "screen": [{"day": "2026-12-22", "apps": []}],
        "surprise": [],
    });
    let answer = phone.sent(body.to_string());
    assert_eq!(answer["counts"]["nights"], 1);
    assert_eq!(
        answer["problems"],
        object!([
            "surprise: Atlas doesn't know this section",
            "sleep 1: unknown sleep stage 'Principale'",
            "sleep 2: it ends before it starts",
            "sleep 4: it must be an object",
            "days 1: it is in the future",
            "days 2: unknown kind 'mood'",
            "screen 1: it has no app with any time, so the day was left as it was",
        ])
    );
    let many = vec!["nonsense"; 25];
    let problems = &phone.send("days", object!(many))["problems"];
    assert_eq!(
        (&problems[20], problems.as_array().unwrap().len()),
        (&"and 5 more".into(), 21)
    );
}

#[test]
fn the_rest_of_a_night_arrives_later() {
    let phone = Phone::new();
    phone.send(
        "sleep",
        object!([core("2026-12-22T23:00Z", "2026-12-23T02:00Z")]),
    );
    let rest = object!([core("2026-12-23T02:00Z", "2026-12-23T06:00Z")]);
    assert_eq!(phone.send("sleep", rest)["counts"]["nights"], 1);
    let nights: Vec<SleepSession> = phone.all();
    assert_eq!(nights.len(), 1);
    assert_eq!(nights[0].started_at.to_string(), "2026-12-22T23:00:00Z");
    assert_eq!(nights[0].ended_at.to_string(), "2026-12-23T06:00:00Z");
    assert_eq!(phone.all::<SleepSessionStage>().len(), 2);
}

#[test]
fn two_stored_halves_become_one_night() {
    let phone = Phone::new();
    let halves = [
        core("2026-12-22T22:00Z", "2026-12-23T00:00Z"),
        core("2026-12-23T04:00Z", "2026-12-23T06:00Z"),
    ];
    phone.send("sleep", object!(halves));
    assert_eq!(phone.all::<SleepSession>().len(), 2);
    phone.send(
        "sleep",
        object!([core("2026-12-23T00:00Z", "2026-12-23T04:00Z")]),
    );
    assert_eq!(phone.all::<SleepSession>().len(), 1);
    assert_eq!(phone.all::<SleepSessionStage>().len(), 3);
}

#[test]
fn todays_apps_grow_and_drop_out() {
    let phone = Phone::new();
    let day = |apps: Value| object!([{"day": "2026-12-23", "apps": apps}]);
    let (video, maps) = (
        object!({"name": "YouTube", "minutes": 10}),
        object!({"name": "Maps", "minutes": 5}),
    );
    phone.send("screen", day(object!([video, maps])));
    phone.send("screen", day(object!([{"name": "YouTube", "minutes": 25}])));
    assert_eq!(phone.minutes("2026-12-23"), named(&[("YouTube", 25.0)]));
    let entries: Vec<Entry> = phone.all();
    assert_eq!(entries.len(), 1);
    assert_eq!(entries[0].value_num, Some(25.0));
}

#[test]
fn known_apps_are_found_and_a_metric_may_share_a_name() {
    let phone = Phone::new();
    let made = |address: &str, body: Value| {
        let (status, answer) = phone.ask(&format!("POST {address}"), body.to_string());
        assert_eq!(status, 201, "{answer}");
    };
    made(
        "/screen/categories",
        object!({"slug": "video", "judgment": "waste"}),
    );
    let app = object!({"slug": "youtube", "category": "video", "name": "YouTube"});
    made("/screen/apps", app);
    let metric = object!({"slug": "reading", "value_type": "duration", "aggregation": "sum",
        "direction": "higher_is_better"});
    made("/metrics", metric);
    let apps = ["youtube", "Reading", "微信"].map(|name| object!({"name": name, "minutes": 5}));
    let day = object!([{"day": "2026-12-22", "apps": apps}]);
    assert_eq!(phone.send("screen", day)["problems"], object!([]));
    let minutes = named(&[("YouTube", 5.0), ("Reading", 5.0), ("微信", 5.0)]);
    assert_eq!(phone.minutes("2026-12-22"), minutes);
    let apps: Vec<ScreenApp> = phone.all();
    assert_eq!(apps[1].slug, "reading-2");
}

#[test]
fn complete_through_never_steps_over_a_missing_day() {
    let phone = Phone::new();
    let days = |days: &[&str]| {
        let maps = object!([{"name": "Maps", "minutes": 1}]);
        let days = days.iter().map(|day| object!({"day": day, "apps": maps}));
        object!({"format": 1, "screen": days.collect::<Vec<_>>()}).to_string()
    };
    phone.sent(days(&["2026-12-20", "2026-12-21", "2026-12-23"]));
    // 21 December is the last finished day without a gap; Rome's midnight is 23:00 UTC.
    assert_eq!(phone.through(), "2026-12-21T23:00:00Z");
    phone.sent(days(&["2026-12-23"]));
    assert_eq!(phone.through(), "2026-12-21T23:00:00Z");
    phone.sent(days(&["2026-12-22", "2026-12-23"]));
    assert_eq!(phone.through(), "2026-12-22T23:00:00Z");
    // Weeks later the phone no longer has the days between.
    let later = "2027-01-25T11:00:00Z";
    let key = format!("Bearer {}", phone.key);
    phone.ask_at(later, &key, "POST /phone/deliveries", days(&["2027-01-24"]));
    assert_eq!(phone.through(), "2027-01-24T23:00:00Z");
}

#[test]
fn an_import_brings_health_back() {
    let phone = Phone::new();
    phone.sent(DELIVERY_FILE);
    let file = phone.get("/export");
    assert_eq!(file["health_days"].as_array().unwrap().len(), 2);
    let (status, answer) = phone.ask("POST /import?replace=true", file.to_string());
    assert_eq!(status, 200, "{answer}");
    assert_eq!(phone.get("/export"), file);
    // What came back is still the phone's, so the next delivery finds it already there.
    assert!(nothing_new(&phone.sent(DELIVERY_FILE)["counts"]));
}

#[test]
fn removing_the_other_data_keeps_the_phones() {
    let phone = Phone::new();
    phone.sent(DELIVERY_FILE);
    let night = r#"{"started_at": "2026-12-01T22:00:00Z", "ended_at": "2026-12-02T06:00:00Z"}"#;
    phone.ask("POST /sleep/sessions", night);
    phone.ask("POST /screen/devices", r#"{"slug": "macbook"}"#);
    let session = r#"{"app": "youtube", "minutes": 30, "device": "macbook"}"#;
    phone.ask("POST /screen/sessions", session);
    let others = || {
        let status = phone.get("/phone");
        [&status["other_nights"], &status["other_screen_sessions"]].map(|count| count.as_i64())
    };
    assert_eq!(others(), [Some(1); 2]);
    assert_eq!(phone.ask("DELETE /phone/other-data", "").0, 204);
    assert_eq!(others(), [Some(0); 2]);
    let devices = phone.get("/screen/devices");
    let devices: Vec<_> = devices.as_array().unwrap().iter().collect();
    assert_eq!((devices.len(), &devices[0]["slug"]), (1, &"iphone".into()));
    let entries: Vec<Entry> = phone.all();
    assert!(entries.iter().all(|entry| entry.source == Source::Phone));
}

// --- The Health file -------------------------------------------------------------------------

const SLEEP: &str = "HKCategoryTypeIdentifierSleepAnalysis";
const STEPS: &str = "HKQuantityTypeIdentifierStepCount";

/// A record on 2 March 2024, from one time to another on it.
fn record(kind: &str, value: &str, unit: &str, source: &str, times: [&str; 2]) -> String {
    let [start, end] = times.map(|time| format!("2024-03-02 {time}:00 +0100"));
    format!(
        "<Record type=\"{kind}\" sourceName=\"{source}\" unit=\"{unit}\" value=\"{value}\" \
         startDate=\"{start}\" endDate=\"{end}\"/>"
    )
}

fn health_document() -> String {
    let stage = |name: &str, times| {
        let value = format!("HKCategoryValueSleepAnalysis{name}");
        record(SLEEP, &value, "", "Watch &amp; co", times)
    };
    let exercise = "HKQuantityTypeIdentifierAppleExerciseTime";
    let oxygen = "HKQuantityTypeIdentifierOxygenSaturation";
    let records = [
        stage("AsleepCore", ["00:30", "04:00"]),
        stage("AsleepREM", ["04:00", "06:00"]),
        stage("SomethingNew", ["04:00", "06:00"]),
        record(STEPS, "400", "count", "Watch", ["09:00", "09:10"]),
        record(STEPS, "300", "count", "Watch", ["10:00", "10:10"]),
        record(STEPS, "650", "count", "iPhone", ["09:00", "10:10"]),
        record(
            "HKQuantityTypeIdentifierBodyMass",
            "72",
            "kg",
            "",
            ["08:00", "08:00"],
        ),
        record(
            "HKQuantityTypeIdentifierHeartRate",
            "60",
            "count/min",
            "",
            ["08:00", "08:00"],
        ),
        record(exercise, "20", "min", "Watch", ["18:00", "18:20"]),
        record(exercise, "15", "min", "Watch", ["19:00", "19:15"]),
        record(exercise, "30", "min", "iPhone", ["18:00", "18:30"]),
        record(oxygen, "0.95", "%", "Watch", ["01:00", "01:00"]),
        record(oxygen, "0.97", "%", "Watch", ["02:00", "02:00"]),
        record(
            "HKQuantityTypeIdentifierRespiratoryRate",
            "14.5",
            "count/min",
            "Watch",
            ["01:00", "01:00"],
        ),
        // From before midnight: it belongs to the day it ends on.
        "<Record type=\"HKQuantityTypeIdentifierAppleSleepingWristTemperature\" \
         sourceName=\"Watch\" unit=\"degC\" value=\"35.25\" \
         startDate=\"2024-03-01 23:30:00 +0100\" endDate=\"2024-03-02 06:00:00 +0100\"/>"
            .to_owned(),
        "<Correlation><Record type=\"HKQuantityTypeIdentifierStepCount\" value=\"x\"/>\
         </Correlation>"
            .to_owned(),
        "<Workout workoutActivityType=\"HKWorkoutActivityTypeCoreTraining\" duration=\"30\" \
         startDate=\"2024-03-02 18:00:00 +0100\" endDate=\"2024-03-02 18:30:00 +0100\">\
         <WorkoutActivity><WorkoutStatistics sum=\"120\" unit=\"kcal\" \
         type=\"HKQuantityTypeIdentifierActiveEnergyBurned\"/></WorkoutActivity></Workout>"
            .to_owned(),
    ];
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE HealthData [\n<!-- Apple's own -->\n\
         <!ELEMENT HealthData (Record|Workout)*>\n<!ATTLIST HealthData locale CDATA #REQUIRED>\n]>\n\
         <HealthData locale=\"it_IT\">\n <ExportDate value=\"2026-12-23 12:00:00 +0100\"/>\n{}\n\
         </HealthData>",
        records.join("\n")
    )
}

fn zipped(documents: &[(&str, &str)]) -> Vec<u8> {
    let mut archive = ZipWriter::new(Cursor::new(Vec::new()));
    for (name, text) in documents {
        archive
            .start_file(*name, SimpleFileOptions::default())
            .unwrap();
        archive.write_all(text.as_bytes()).unwrap();
    }
    archive.finish().unwrap().into_inner()
}

fn health_file() -> Vec<u8> {
    let doctors = format!("<ClinicalDocument/>{}", " ".repeat(9999));
    zipped(&[
        ("apple_health_export/export_cda.xml", &doctors),
        ("apple_health_export/dati esportati.xml", &health_document()),
    ])
}

#[test]
fn the_past_is_previewed_then_saved_once() {
    let phone = Phone::new();
    let (status, preview) = phone.ask("POST /phone/history", health_file());
    assert_eq!(status, 200, "{preview}");
    let counts = object!({"nights": 1, "figures": 6, "workouts": 1});
    assert_eq!(
        preview,
        object!({"saved": false, "counts": counts, "first_day": "2024-03-02",
            "last_day": "2024-03-02", "skipped": 1})
    );
    assert!(phone.all::<SleepSession>().is_empty() && phone.all::<HealthDay>().is_empty());

    let save = || phone.ask("POST /phone/history?save=true", health_file()).1;
    assert_eq!(save()["counts"], counts);
    let figures: Vec<HealthDay> = phone.all();
    let figures: Vec<_> = figures.iter().map(|row| (row.kind, row.value)).collect();
    let expected = [
        (HealthKind::Steps, 700.0),
        (HealthKind::ActiveMinutes, 35.0),
        (HealthKind::Weight, 72.0),
        (HealthKind::BreathingRate, 14.5),
        (HealthKind::BloodOxygen, 96.0),
        (HealthKind::SkinTemperature, 35.25),
    ];
    assert_eq!(figures, expected);
    assert!(
        phone
            .all::<HealthDay>()
            .iter()
            .all(|row| row.day.to_string() == "2024-03-02")
    );
    let workouts: Vec<HealthWorkout> = phone.all();
    assert_eq!(workouts[0].activity, "Core training");
    assert_eq!(workouts[0].energy_kcal, Some(120.0));
    let nights: Vec<SleepSession> = phone.all();
    assert_eq!(nights[0].device.as_deref(), Some("Watch & co"));
    assert!(nothing_new(&save()["counts"]));
}

#[test]
fn the_past_never_replaces_a_figure_the_phone_sent() {
    let phone = Phone::new();
    let steps = object!([{"kind": "steps", "day": "2024-03-02", "value": 690}]);
    phone.send("days", steps);
    phone.ask("POST /phone/history?save=true", health_file());
    let figures: Vec<HealthDay> = phone.all();
    assert_eq!(figures[0].value, 690.0);
}

#[test]
fn another_file_is_not_the_past() {
    let phone = Phone::new();
    let whole = health_document();
    let cut = &whole[..whole.len() - 20];
    for file in [
        b"not a zip".to_vec(),
        Vec::new(),
        zipped(&[("notes.xml", "<Notes/>")]),
        zipped(&[("notes.txt", &whole)]),
        zipped(&[("export.xml", cut)]),
    ] {
        let (status, answer) = phone.ask("POST /phone/history?save=true", file);
        assert_eq!(
            (status, &answer["detail"]),
            (400, &NOT_HEALTH_EXPORT.into())
        );
    }
    assert!(phone.all::<HealthDay>().is_empty());
}

// --- What the Health page shows of it --------------------------------------------------------

#[test]
fn the_health_page_reads_what_the_phone_sent() {
    let phone = Phone::new();
    assert_eq!(phone.get("/health/view")["figures"], object!([]));

    let mut days = Vec::new();
    for day in 10..=23 {
        let day = format!("2026-12-{day}");
        days.push(object!({"kind": "steps", "day": day, "value": 8000}));
        days.push(object!({"kind": "skin_temperature", "day": day, "value": "95.0", "unit": "°F"}));
    }
    days.push(object!({"kind": "steps", "day": "2026-12-23", "value": 120}));
    days.push(object!({"kind": "blood_oxygen", "day": "2026-10-01", "value": 0.97, "unit": "%"}));
    assert_eq!(phone.send("days", days.into())["problems"], object!([]));
    phone.send(
        "sleep",
        object!([core("2026-12-23T00:00", "2026-12-23T07:00")]),
    );

    let view = phone.get("/health/view?days=3");
    assert_eq!(
        view["days"],
        object!(["2026-12-21", "2026-12-22", "2026-12-23"])
    );
    assert_eq!(view["nights"][0], Value::Null);
    assert_eq!(view["nights"][2]["asleep_minutes"], 420.0);
    assert_eq!(view["average_asleep"], 420.0);
    assert_eq!(view["usual_asleep"], Value::Null);
    assert_eq!(
        view["figures"],
        object!([
            // Today's steps are still being counted, so they are not in the average.
            {"kind": "steps", "values": [8000.0, 8000.0, 120.0], "average": 8000.0,
                "usual": {"low": 7999.0, "high": 8001.0}, "change": null},
            // It arrived once, long ago: it keeps its place on the page.
            {"kind": "blood_oxygen", "values": [null, null, null], "average": null, "usual": null,
                "change": null},
            {"kind": "skin_temperature", "values": [0.0, 0.0, 0.0], "average": 0.0,
                "usual": {"low": -0.1, "high": 0.1}, "change": null},
        ])
    );
}
