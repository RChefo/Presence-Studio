#![cfg_attr(windows, windows_subsystem = "windows")]
//! Background engine of Presence Studio.
//!
//! - `presence-engine --background` starts quietly. This is what the startup entry runs.
//! - `presence-engine` also opens the interface.
//! - `presence-engine --quit` ends a running engine. Installers use it.
//! - `presence-engine --remove` ends it and removes everything registered with the system.
//! - `presence-engine --version` prints the version.
//! - `--updated-to` and `--update-failed` are how the updater starts it, see `update.rs`.

mod clients;
mod engine;
mod limits;
mod sources;
mod startup;
mod store;
mod text;
mod tray;
mod update;

use engine::{Engine, Msg, Real};
use presence_core::api::FinishedUpdate;
use presence_discord::Client;
use presence_link::update::{DONE, FAILED, INSTALL, must_wait};
use presence_link::{Hello, PROTOCOL, Role, Server, connect, data_dir, endpoint_file};
use std::{
    io,
    process::ExitCode,
    sync::mpsc::{channel, sync_channel},
    thread,
    time::Duration,
};
use store::Store;

const USAGE: &str = "\
presence-engine                also opens the interface
presence-engine --background   starts quietly
presence-engine --quit         ends the running engine
presence-engine --remove       ends it and removes everything registered with the system";

fn main() -> ExitCode {
    let mut args: Vec<String> = std::env::args().skip(1).collect();
    if args == ["--version"] {
        println!("{}", env!("CARGO_PKG_VERSION"));
        return ExitCode::SUCCESS;
    }
    if args == [INSTALL] {
        return match update::install() {
            Ok(()) => ExitCode::SUCCESS,
            Err(_) => ExitCode::FAILURE,
        };
    }
    let at = args.iter().position(|a| a == DONE || a == FAILED);
    let finished = at.filter(|at| at + 1 < args.len()).map(|at| {
        let version = args.remove(at + 1);
        FinishedUpdate {
            ok: args.remove(at) == DONE,
            version,
        }
    });
    let has = |flag: &str| args.iter().any(|a| a == flag);
    // Never start by accident because of a mistyped argument.
    if args
        .iter()
        .any(|a| !["--background", "--quit", "--remove"].contains(&a.as_str()))
    {
        eprintln!("{USAGE}");
        return ExitCode::from(2);
    }
    let result = if has("--quit") || has("--remove") {
        let ended = stop_running();
        if has("--remove") && !presence_link::is_separate() {
            let _ = startup::set(false);
            startup::browsers(false);
        }
        ended
    } else {
        run(has("--background"), finished)
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}

/// Send one request to a running engine and wait until it was handled.
fn ask(request: serde_json::Value) -> io::Result<()> {
    let hello = Hello {
        protocol: PROTOCOL,
        role: Role::Helper,
        name: "Launcher".into(),
    };
    let (done, answered) = channel();
    // An engine that hangs must not make an installer wait for ever.
    thread::spawn(move || {
        let talk = || {
            let (mut reader, mut writer) = connect(&data_dir(), &hello)?;
            writer.send(&request)?;
            while let Some(v) = reader.receive::<serde_json::Value>()? {
                if v["id"] == 1 {
                    break;
                }
            }
            Ok(())
        };
        let _ = done.send(talk());
    });
    answered
        .recv_timeout(Duration::from_secs(5))
        .unwrap_or_else(|_| Err(io::ErrorKind::TimedOut.into()))
}

fn stop_running() -> io::Result<()> {
    let dir = data_dir();
    if !dir.is_dir() {
        return Ok(());
    }
    let asked = ask(serde_json::json!({ "id": 1, "method": "quit" }));
    // The lock is released when the process is really gone, so files can be replaced.
    for _ in 0..if asked.is_ok() { 100 } else { 10 } {
        if Store::open(&dir)?.is_some() {
            return Ok(());
        }
        thread::sleep(Duration::from_millis(50));
    }
    let why = asked.map_or_else(|e| e.to_string(), |()| "it was asked to".into());
    Err(io::Error::other(format!("the engine did not stop: {why}")))
}

fn run(quiet: bool, finished: Option<FinishedUpdate>) -> io::Result<()> {
    let dir = data_dir();
    if finished.is_none() && must_wait(&dir, !quiet) {
        return Ok(());
    }
    let Some(store) = Store::open(&dir)? else {
        // Already running: a second launch only brings up the interface.
        return if quiet {
            Ok(())
        } else {
            ask(serde_json::json!({ "id": 1, "method": "open", "params": { "page": null } }))
        };
    };
    presence_link::finish_forgetting(&dir);
    if presence_link::update::dir(&dir).exists() {
        let dir = dir.clone();
        thread::spawn(move || {
            // The updater ends soon after it has seen that this engine works.
            thread::sleep(Duration::from_secs(10));
            presence_link::update::clean(&dir);
            update::remove_aside();
        });
    }
    let server = Server::bind(&dir)?;
    let endpoint = endpoint_file(&dir);
    // Bounded: a flood from one client slows that client down, not the whole system.
    let (core, inbox) = sync_channel::<Msg>(256);

    let c = core.clone();
    let discord = Client::start(move |e| drop(c.send(Msg::Discord(e))))?;
    let c = core.clone();
    thread::Builder::new()
        .name("accept".into())
        .stack_size(96 * 1024)
        .spawn(move || clients::serve(server, c))?;

    let c = core.clone();
    presence_platform::run(
        move |e| drop(c.send(Msg::Os(e))),
        move |handle| {
            let stop = handle.clone();
            let body = move || {
                let engine = Engine::new(
                    Real {
                        discord,
                        handle,
                        core: core.clone(),
                    },
                    store,
                    finished,
                );
                if !quiet {
                    let _ = core.send(Msg::Os(presence_platform::OsEvent::Menu("open".into())));
                }
                drop(core);
                let store = engine.run(inbox);
                presence_platform::finished();
                let _ = std::fs::remove_file(endpoint);
                // Keep the lock until the process is gone. Installers wait for it.
                std::mem::forget(store);
                stop.post(|shell| shell.quit());
            };
            thread::Builder::new()
                .name("core".into())
                .stack_size(512 * 1024)
                .spawn(body)
                .expect("start the core thread");
        },
    )
}
