//! Atlas: a single-user, local-first life tracker. This crate is the whole server: the HTTP API
//! over one SQLite file, the web app's files, and the admin commands.
//!
//! `base` holds the tools, `db` the tables, `web` the HTTP side. Every other module is one
//! feature: its rules, what it reads and writes, and its routes (docs/architecture/overview.md).

mod app;
mod base;
mod calendars;
mod captures;
mod challenges;
mod claude;
pub mod cli;
mod days;
mod db;
mod demo;
#[cfg(test)]
mod drift;
mod habits;
mod health;
mod home;
mod internet;
mod library;
mod notes;
mod phone;
mod port;
mod prism;
mod quests;
#[cfg(test)]
mod scenarios;
mod screen;
pub mod settings;
mod sleep;
mod trackers;
mod web;

fn routes() -> Vec<app::Route> {
    [
        trackers::routes(),
        sleep::routes(),
        health::routes(),
        screen::routes(),
        library::routes(),
        habits::routes(),
        quests::routes(),
        challenges::routes(),
        days::routes(),
        home::routes(),
        calendars::routes(),
        captures::routes(),
        notes::routes(),
        phone::routes(),
        prism::routes(),
        port::routes(),
        claude::routes(),
    ]
    .into_iter()
    .flatten()
    .collect()
}
