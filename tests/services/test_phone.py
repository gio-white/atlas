import io
import json
import zipfile
from datetime import UTC, date, datetime
from pathlib import Path

import pytest
from sqlmodel import select

from atlas.db.models import (
    Entry,
    HealthDay,
    HealthWorkout,
    PhoneDelivery,
    PhoneKey,
    ScreenApp,
    ScreenDevice,
    ScreenSession,
    SleepSession,
    SleepSessionStage,
)
from atlas.domain import Aggregation, Direction, Source, ValueType
from atlas.domain.instants import as_utc
from atlas.services import (
    create_metric,
    create_screen_app,
    create_screen_category,
    export_all,
    import_all,
    log_screen_session,
    log_sleep_session,
    screen_dashboard,
    sleep_view,
)
from atlas.services import phone as phone_service
from atlas.services.errors import ValidationError
from atlas.services.phone import (
    create_phone_key,
    delete_other_data,
    import_health_history,
    phone_status,
    receive_delivery,
    use_phone_key,
)

DELIVERY = Path(__file__).parents[1] / "fixtures" / "phone" / "delivery.json"


@pytest.fixture(autouse=True)
def rome(monkeypatch):
    monkeypatch.setenv("ATLAS_TZ", "Europe/Rome")


@pytest.fixture(autouse=True)
def now(monkeypatch):
    """Freeze the service's clock at 23 December 2026, noon in Rome."""

    class Clock(datetime):
        current = datetime(2026, 12, 23, 11, tzinfo=UTC)

        @classmethod
        def now(cls, tz=None):
            return cls.current if tz is not None else cls.current.replace(tzinfo=None)

    monkeypatch.setattr(phone_service, "datetime", Clock)
    monkeypatch.setattr("atlas.services.phone_history.datetime", Clock)
    return Clock


def send(session, **sections):
    return receive_delivery(session, json.dumps({"format": 1, **sections}).encode())


def screen_minutes(session, day):
    names = {app.id: app.name for app in session.exec(select(ScreenApp)).all()}
    rows = session.exec(select(ScreenSession).where(ScreenSession.occurred_on == day)).all()
    return {names[row.app_id]: row.minutes for row in rows}


def test_a_whole_delivery(session):
    result = receive_delivery(session, DELIVERY.read_bytes())
    assert result.problems == []
    assert result.counts == {"nights": 1, "figures": 2, "workouts": 1, "screen_days": 2}

    night = sleep_view(session, as_of=date(2026, 12, 23)).night
    assert night is not None
    assert (night.bed_offset, night.wake_offset) == (-30, 420)
    assert (night.stages.light, night.stages.deep, night.stages.rem) == (90, 60, 290)
    assert session.exec(select(SleepSession)).one().device == "Apple Watch"

    assert {(row.kind, row.value) for row in session.exec(select(HealthDay)).all()} == {
        ("steps", 8123),
        ("weight", 71.4),
    }
    assert session.exec(select(HealthWorkout)).one().distance_km == 7.2
    assert screen_minutes(session, date(2026, 12, 22)) == {"YouTube": 65, "Safari": 54}
    dashboard = screen_dashboard(session, as_of=date(2026, 12, 23))
    assert dashboard.total == 131
    assert {category.name for category in dashboard.categories} == {"Not sorted yet"}


def test_sending_it_again_changes_nothing(session):
    receive_delivery(session, DELIVERY.read_bytes())
    before = export_all(session)
    result = receive_delivery(session, DELIVERY.read_bytes())
    assert set(result.counts.values()) == {0}
    assert export_all(session) == before


def test_a_bad_record_is_named_and_the_rest_is_kept(session):
    result = send(
        session,
        sleep=[
            {"stage": "Principale", "start": "2026-12-23T00:00Z", "end": "2026-12-23T01:00Z"},
            {"stage": "Core", "start": "2026-12-23T01:00Z", "end": "2026-12-23T00:00Z"},
            {"stage": "Core", "start": "2026-12-23T00:00Z", "end": "2026-12-23T05:00Z"},
            "nonsense",
        ],
        days=[{"kind": "steps", "day": "2027-05-01", "value": 1}, {"kind": "mood"}],
        screen=[{"day": "2026-12-22", "apps": []}],
        surprise=[],
    )
    assert result.counts["nights"] == 1
    assert [problem.split(":")[0] for problem in result.problems] == [
        "surprise",
        "sleep 1",
        "sleep 2",
        "sleep 4",
        "days 1",
        "days 2",
        "screen 1",
    ]


@pytest.mark.parametrize("body", [b"", b"[]", b"\xff", b"{}", b'{"format": 2}'])
def test_what_is_not_a_delivery_is_refused(session, body):
    with pytest.raises(ValidationError):
        receive_delivery(session, body)
    assert session.exec(select(PhoneDelivery)).all() == []


def test_the_rest_of_a_night_arrives_later(session):
    def core(start, end):
        return {"stage": "Core", "start": start, "end": end, "device": "Watch"}

    send(session, sleep=[core("2026-12-22T23:00Z", "2026-12-23T02:00Z")])
    result = send(session, sleep=[core("2026-12-23T02:00Z", "2026-12-23T06:00Z")])
    assert result.counts["nights"] == 1
    row = session.exec(select(SleepSession)).one()
    assert as_utc(row.started_at) == datetime(2026, 12, 22, 23, tzinfo=UTC)
    assert as_utc(row.ended_at) == datetime(2026, 12, 23, 6, tzinfo=UTC)
    assert len(session.exec(select(SleepSessionStage)).all()) == 2


def test_two_stored_halves_become_one_night(session):
    def core(start, end):
        return {"stage": "Core", "start": start, "end": end}

    send(
        session,
        sleep=[
            core("2026-12-22T22:00Z", "2026-12-23T00:00Z"),
            core("2026-12-23T04:00Z", "2026-12-23T06:00Z"),
        ],
    )
    assert len(session.exec(select(SleepSession)).all()) == 2
    send(session, sleep=[core("2026-12-23T00:00Z", "2026-12-23T04:00Z")])
    assert len(session.exec(select(SleepSession)).all()) == 1
    assert len(session.exec(select(SleepSessionStage)).all()) == 3


def test_todays_apps_grow_and_drop_out(session):
    day = "2026-12-23"
    apps = [{"name": "YouTube", "minutes": 10}, {"name": "Maps", "minutes": 5}]
    send(session, screen=[{"day": day, "apps": apps}])
    send(session, screen=[{"day": day, "apps": [{"name": "YouTube", "minutes": 25}]}])
    assert screen_minutes(session, date(2026, 12, 23)) == {"YouTube": 25}
    assert [entry.value_num for entry in session.exec(select(Entry)).all()] == [25]


def test_known_apps_keep_their_category_and_a_metric_may_share_the_name(session):
    create_screen_category(session, "video", judgment="waste")
    create_screen_app(session, "youtube", category_slug="video", name="YouTube")
    create_metric(
        session,
        "reading",
        value_type=ValueType.DURATION,
        aggregation=Aggregation.SUM,
        direction=Direction.HIGHER_IS_BETTER,
    )
    apps = [{"name": name, "minutes": 5} for name in ("youtube", "Reading", "微信")]
    result = send(session, screen=[{"day": "2026-12-22", "apps": apps}])
    assert result.problems == []
    assert screen_minutes(session, date(2026, 12, 22)) == {"YouTube": 5, "Reading": 5, "微信": 5}


def through(session):
    return as_utc(session.exec(select(ScreenDevice)).one().complete_through)


def test_complete_through_never_steps_over_a_missing_day(session, now):
    def days(*numbers):
        return [
            {"day": f"2026-12-{number:02}", "apps": [{"name": "Maps", "minutes": 1}]}
            for number in numbers
        ]

    send(session, screen=days(20, 21, 23))
    # 21 December is the last finished day without a gap; Rome's midnight is 23:00 UTC.
    assert through(session) == datetime(2026, 12, 21, 23, tzinfo=UTC)
    send(session, screen=days(23))
    assert through(session) == datetime(2026, 12, 21, 23, tzinfo=UTC)
    send(session, screen=days(22, 23))
    assert through(session) == datetime(2026, 12, 22, 23, tzinfo=UTC)
    # Weeks later the phone no longer has the days between.
    now.current = datetime(2027, 1, 25, 11, tzinfo=UTC)
    send(session, screen=[{"day": "2027-01-24", "apps": [{"name": "Maps", "minutes": 1}]}])
    assert through(session) == datetime(2027, 1, 24, 23, tzinfo=UTC)


def test_the_key_is_kept_as_a_hash(session):
    made = create_phone_key(session, " My iPhone ")
    row = session.exec(select(PhoneKey)).one()
    assert (row.name, row.last_used_at) == ("My iPhone", None)
    assert made.key not in (row.key_hash, json.dumps(export_all(session)))
    assert not use_phone_key(session, made.key + "x")
    assert use_phone_key(session, made.key)
    assert session.exec(select(PhoneKey)).one().last_used_at is not None


def test_export_and_import_carry_health(session):
    receive_delivery(session, DELIVERY.read_bytes())
    payload = export_all(session)
    assert len(payload["health_days"]) == 2
    import_all(session, payload, replace=True)
    assert export_all(session) == payload
    # What came back is still the phone's, so the next delivery finds it already there.
    assert set(receive_delivery(session, DELIVERY.read_bytes()).counts.values()) == {0}


def test_removing_the_other_data_keeps_the_phones(session):
    receive_delivery(session, DELIVERY.read_bytes())
    log_sleep_session(
        session,
        started_at=datetime(2026, 12, 1, 22, tzinfo=UTC),
        ended_at=datetime(2026, 12, 2, 6, tzinfo=UTC),
    )
    session.add(ScreenDevice(slug="macbook", name="MacBook"))
    session.commit()
    log_screen_session(
        session,
        "youtube",
        minutes=30,
        occurred_on=date(2026, 12, 1),
        device_slug="macbook",
    )
    status = phone_status(session)
    assert (status.other_nights, status.other_screen_sessions) == (1, 1)
    delete_other_data(session)
    status = phone_status(session)
    assert (status.other_nights, status.other_screen_sessions) == (0, 0)
    assert (status.nights, status.screen_days) == (1, 2)
    active = {row.slug for row in session.exec(select(ScreenDevice)).all() if not row.archived_at}
    assert active == {"iphone"}
    assert {entry.source for entry in session.exec(select(Entry)).all()} == {Source.PHONE}


EXPORT = """<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE HealthData [<!ELEMENT HealthData (Record|Workout)*>]>
<HealthData locale="it_IT">
 <ExportDate value="2026-12-23 12:00:00 +0100"/>
 {records}
</HealthData>"""


def record(kind, value, start, end, source="Watch", unit=""):
    return (
        f'<Record type="{kind}" sourceName="{source}" unit="{unit}" value="{value}"'
        f' startDate="{start}" endDate="{end}"/>'
    )


def export_file(*records, name="apple_health_export/dati esportati.xml"):
    file = io.BytesIO()
    with zipfile.ZipFile(file, "w") as archive:
        archive.writestr("apple_health_export/export_cda.xml", "<ClinicalDocument/>" + " " * 9999)
        archive.writestr(name, EXPORT.format(records="\n".join(records)))
    file.seek(0)
    return file


SLEEP = "HKCategoryTypeIdentifierSleepAnalysis"
STEPS = "HKQuantityTypeIdentifierStepCount"
RECORDS = (
    record(
        SLEEP,
        "HKCategoryValueSleepAnalysisAsleepCore",
        "2024-03-01 23:00:00 +0100",
        "2024-03-02 04:00:00 +0100",
    ),
    record(
        SLEEP,
        "HKCategoryValueSleepAnalysisAsleepREM",
        "2024-03-02 04:00:00 +0100",
        "2024-03-02 06:00:00 +0100",
    ),
    record(
        SLEEP,
        "HKCategoryValueSleepAnalysisSomethingNew",
        "2024-03-02 04:00:00 +0100",
        "2024-03-02 06:00:00 +0100",
    ),
    record(STEPS, "400", "2024-03-02 09:00:00 +0100", "2024-03-02 09:10:00 +0100", unit="count"),
    record(STEPS, "300", "2024-03-02 10:00:00 +0100", "2024-03-02 10:10:00 +0100", unit="count"),
    record(
        STEPS, "650", "2024-03-02 09:00:00 +0100", "2024-03-02 10:10:00 +0100", "iPhone", "count"
    ),
    record(
        "HKQuantityTypeIdentifierBodyMass",
        "72",
        "2024-03-02 08:00:00 +0100",
        "2024-03-02 08:00:00 +0100",
        unit="kg",
    ),
    record(
        "HKQuantityTypeIdentifierHeartRate",
        "60",
        "2024-03-02 08:00:00 +0100",
        "2024-03-02 08:00:00 +0100",
        unit="count/min",
    ),
    '<Workout workoutActivityType="HKWorkoutActivityTypeCoreTraining" duration="30"'
    ' startDate="2024-03-02 18:00:00 +0100" endDate="2024-03-02 18:30:00 +0100">'
    '<WorkoutStatistics type="HKQuantityTypeIdentifierActiveEnergyBurned" sum="120" unit="kcal"/>'
    "</Workout>",
)


def test_history_is_previewed_then_saved_once(session):
    preview = import_health_history(session, export_file(*RECORDS), save=False)
    assert preview.counts == {"nights": 1, "figures": 2, "workouts": 1}
    assert (preview.first_day, preview.last_day, preview.skipped) == (
        date(2024, 3, 2),
        date(2024, 3, 2),
        1,
    )
    assert session.exec(select(SleepSession)).all() == []

    saved = import_health_history(session, export_file(*RECORDS), save=True)
    assert saved.counts == preview.counts
    figures = {row.kind: row.value for row in session.exec(select(HealthDay)).all()}
    assert figures == {"steps": 700, "weight": 72}
    workout = session.exec(select(HealthWorkout)).one()
    assert (workout.activity, workout.energy_kcal) == ("Core training", 120)
    again = import_health_history(session, export_file(*RECORDS), save=True)
    assert set(again.counts.values()) == {0}


def test_history_never_replaces_a_figure_the_phone_sent(session):
    send(session, days=[{"kind": "steps", "day": "2024-03-02", "value": 690}])
    import_health_history(session, export_file(*RECORDS), save=True)
    figures = {row.kind: row.value for row in session.exec(select(HealthDay)).all()}
    assert figures["steps"] == 690


def test_history_refuses_another_file(session):
    other = io.BytesIO()
    with zipfile.ZipFile(other, "w") as archive:
        archive.writestr("notes.xml", "<Notes/>")
    for file in (io.BytesIO(b"not a zip"), other):
        file.seek(0)
        with pytest.raises(ValidationError, match="Health export"):
            import_health_history(session, file, save=True)


def test_line_breaks_inside_a_text_are_read():
    """Shortcuts can't easily escape them, though strict JSON forbids them."""
    body = b'{"format": 1, "screen": [{"day": "2026-12-22", "lines": "YouTube (5m)\nSafari (4m)"}]}'
    delivery = phone_service.read_delivery(body)
    assert [app.name for app in delivery.screen[0].apps] == ["YouTube", "Safari"]
    assert delivery.problems == []
