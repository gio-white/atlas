//! The admin commands: run the app, create the database, back it up, and load it again.

use std::process::ExitCode;
use std::sync::Arc;

use crate::app::App;
use crate::base::Clock;
use crate::settings::Settings;
use crate::{calendars, captures, db, routes, web};

const HELP: &str =
    "Atlas: run the app, create the database, and back it up. The rest is the web app.

Usage: atlas <command>

  serve                       serve the API and the web app on localhost
  init                        create the database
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
