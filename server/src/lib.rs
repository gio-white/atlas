//! Atlas: a single-user, local-first life tracker. This crate is the whole server: the HTTP API
//! over one SQLite file, the web app's files, and the admin commands.
//!
//! `base` holds the tools, `db` the tables, `web` the HTTP side. Every other module is one
//! feature: its rules, what it reads and writes, and its routes (docs/architecture/overview.md).

mod app;
mod base;
pub mod cli;
mod db;
mod habits;
mod internet;
mod library;
mod quests;
mod screen;
pub mod settings;
mod sleep;
mod trackers;
mod web;

fn routes() -> Vec<app::Route> {
    [
        trackers::routes(),
        sleep::routes(),
        screen::routes(),
        library::routes(),
        habits::routes(),
        quests::routes(),
    ]
    .into_iter()
    .flatten()
    .collect()
}
