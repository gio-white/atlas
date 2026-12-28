//! The admin commands: run the app, create the database, back it up, and load it again.

use std::process::ExitCode;
use std::sync::Arc;

use crate::app::App;
use crate::base::{Clock, Day, Store, pretty};
use crate::settings::Settings;
use crate::{calendars, captures, db, demo, port, routes, web};

const HELP: &str =
    "Atlas: run the app, create the database, and back it up. The rest is the web app.

Usage: atlas <command>

  serve                       serve the API and the web app on localhost
  init                        create the database
  seed [--year] [--replace] [--on DAY]
                              load four weeks of demo data, or a whole year for Prism, dated
                              relative to today or DAY
  export                      write everything you recorded to stdout, as JSON
  import FILE [--replace]     load an export into what is there, or in its place
";

pub fn main() -> ExitCode {
    let words: Vec<String> = std::env::args().skip(1).collect();
    let words: Vec<&str> = words.iter().map(String::as_str).collect();
    match run(&words) {
        Ok(()) => ExitCode::SUCCESS,
        Err(why) => {
            eprintln!("{why}");
            ExitCode::FAILURE
        }
    }
}

fn run(words: &[&str]) -> Result<(), String> {
    match words {
        ["serve"] => serve(),
        ["init"] => {
            let settings = Settings::load()?;
            open(&settings)?;
            println!("Initialized {}", settings.db_path.display());
            Ok(())
        }
        ["seed", options @ ..] => {
            let (mut replace, mut day, mut left) = (false, None, options.iter());
            let mut which = demo::Demo::Weeks;
            while let Some(option) = left.next() {
                match *option {
                    "--replace" => replace = true,
                    "--year" => which = demo::Demo::Year,
                    "--on" => {
                        let text = left.next().copied().unwrap_or_default();
                        let found = Day::parse(text);
                        day = Some(found.ok_or_else(|| format!("not a date: {text:?}"))?);
                    }
                    other => return Err(format!("unknown option: {other}\n\n{HELP}")),
                }
            }
            let done = with_store(|store| {
                demo::load(store, day.unwrap_or_else(|| store.today()), which, replace)
            })?;
            println!("{done}");
            Ok(())
        }
        ["export"] => {
            println!("{}", pretty(&with_store(port::export)?));
            Ok(())
        }
        ["import", path] => import(path, false),
        ["import", path, "--replace"] | ["import", "--replace", path] => import(path, true),
        [] | ["help" | "--help" | "-h"] => {
            print!("{HELP}");
            Ok(())
        }
        other => Err(format!("unknown command: {}\n\n{HELP}", other.join(" "))),
    }
}

fn open(settings: &Settings) -> Result<rusqlite::Connection, String> {
    db::open(&settings.db_path, &settings.zone, Clock::default())
        .map_err(|error| format!("could not open {}: {error}", settings.db_path.display()))
}

/// Runs `work` in one transaction: a failure leaves the database as it was.
fn with_store<T>(work: impl FnOnce(&Store<'_>) -> crate::base::Result<T>) -> Result<T, String> {
    let settings = Settings::load()?;
    let app = App::new(open(&settings)?, settings);
    app.store(Clock::default(), work)
        .map_err(|error| error.to_string())
}

fn import(path: &str, replace: bool) -> Result<(), String> {
    let text = std::fs::read(path).map_err(|error| format!("could not read {path}: {error}"))?;
    let file = serde_json::from_slice(&text)
        .map_err(|error| format!("invalid JSON in {path}: {error}"))?;
    let serde_json::Value::Object(file) = file else {
        return Err("import file must be a JSON object".into());
    };
    let done = with_store(|store| port::import(store, file, replace))?;
    let what = if replace {
        "replaced and imported"
    } else {
        "imported"
    };
    println!("{what} {path}");
    for note in done.notes {
        println!("{note}");
    }
    Ok(())
}

fn serve() -> Result<(), String> {
    let settings = Settings::load()?;
    let port = settings.port;
    let db = open(&settings)?;
    let app = Arc::new(App::new(db, settings));
    captures::start(&app);
    calendars::start(&app);
    let router = web::router(app, routes(), web::find_built_app());
    tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()
        .and_then(|runtime| runtime.block_on(web::serve(router, port)))
        .map_err(|error| format!("could not serve: {error}"))
}
