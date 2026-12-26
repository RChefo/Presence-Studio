//! Relays messages between one browser and the engine.
//!
//! The browser's first message names it: `{ "name": "Firefox" }`. After that it sends reports
//! as described in `docs/PROTOCOL.md`. It receives everything the engine sends, plus
//!
//! ```json
//! { "event": "engine", "state": "connected" }
//! ```
//!
//! with `connected`, `offline` (the engine is not running) or `refused` (it is running and hung
//! up at once, for example because it speaks another protocol version).

use crate::{frame, watch::Watch};
use presence_link::{
    Hello, PROTOCOL, RECONNECT, Role, SOURCE_LINE, Writer, connect, data_dir, endpoint_file,
};
use serde::Deserialize;
use std::{
    io::{self, Read},
    path::Path,
    sync::{Arc, Mutex, PoisonError},
    thread,
    time::Duration,
};

const FIRST_PAUSE: Duration = Duration::from_secs(1);
const LONGEST_PAUSE: Duration = Duration::from_secs(60);
/// Time for an engine that is ending to be gone.
const SECOND_LOOK: Duration = Duration::from_millis(200);

type Engine = Arc<Mutex<Option<Writer>>>;

#[derive(Deserialize)]
struct Introduction {
    name: String,
}

/// Runs until the browser closes standard input. Returning from here ends the process, and with
/// it the connection to the engine, which withdraws everything this browser reported.
pub fn run() -> io::Result<()> {
    let mut input = io::stdin().lock();
    let Some(first) = frame::read(&mut input, SOURCE_LINE)? else {
        return Ok(());
    };
    let intro: Introduction = serde_json::from_slice(&first)?;
    // The role is fixed here. An extension can never become an interface.
    let hello = Hello {
        protocol: PROTOCOL,
        role: Role::Browser,
        name: intro.name.chars().take(64).collect(),
    };

    let engine = Engine::default();
    let link = engine.clone();
    thread::Builder::new()
        .name("engine".into())
        .stack_size(128 * 1024)
        .spawn(move || {
            // The browser is gone when writing fails; the main thread sees that too.
            let _ = keep_connected(&data_dir(), &hello, &link);
        })?;
    relay(&mut input, &engine)
}

fn relay(input: &mut impl Read, engine: &Engine) -> io::Result<()> {
    // One byte less than a line may have, for the line break.
    while let Some(mut message) = frame::read(input, SOURCE_LINE - 1)? {
        // JSON may contain line breaks between values, a line of the protocol may not.
        message
            .iter_mut()
            .filter(|b| matches!(b, b'\n' | b'\r'))
            .for_each(|b| *b = b' ');
        message.push(b'\n');
        if let Some(w) = engine
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .as_mut()
        {
            // A dead connection is noticed and reported by the other thread.
            let _ = w.raw(&message);
        }
    }
    Ok(())
}

fn say(state: &str) -> io::Result<()> {
    frame::write(
        &mut io::stdout().lock(),
        format!(r#"{{"event":"engine","state":"{state}"}}"#).as_bytes(),
    )
}

fn keep_connected(dir: &Path, hello: &Hello, engine: &Engine) -> io::Result<()> {
    let mut pause = FIRST_PAUSE;
    let mut said = "";
    let mut hung_up = false;
    loop {
        // Before connecting, so an engine that starts in between is not missed.
        let watch = Watch::new(dir);
        let mut state = "offline";
        if let Ok((mut reader, writer)) = connect(dir, hello) {
            *engine.lock().unwrap_or_else(PoisonError::into_inner) = Some(writer);
            state = "refused";
            while let Ok(Some(line)) = reader.line() {
                if line == RECONNECT {
                    break;
                }
                if state == "refused" {
                    // The engine answers a hello it accepts with its policy.
                    state = "offline";
                    said = "connected";
                    pause = FIRST_PAUSE;
                    say(said)?;
                }
                frame::write(&mut io::stdout().lock(), &line)?;
            }
            *engine.lock().unwrap_or_else(PoisonError::into_inner) = None;
        }
        // An engine that is ending still takes a connection. One that refuses does it again.
        if state == "refused" && !hung_up {
            hung_up = true;
            thread::sleep(SECOND_LOOK);
            continue;
        }
        hung_up = state == "refused";
        if said != state {
            say(state)?;
            said = state;
        }
        match watch {
            // Nothing to connect to: sleep until the directory changes.
            Some(w) if state == "offline" && !endpoint_file(dir).exists() => {
                w.wait(LONGEST_PAUSE);
                pause = FIRST_PAUSE;
            }
            // The file was left by an engine that was killed, or is not complete yet.
            Some(w) if state == "offline" => {
                w.wait(pause);
                pause = (pause * 2).min(LONGEST_PAUSE);
            }
            _ => {
                thread::sleep(pause);
                pause = (pause * 2).min(LONGEST_PAUSE);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_without_an_engine_are_dropped_and_the_end_of_input_ends_the_relay() {
        let mut wire = Vec::new();
        frame::write(&mut wire, b"{\"active\":\ntrue}").unwrap();
        relay(&mut &wire[..], &Engine::default()).unwrap();
    }

    #[test]
    fn a_message_longer_than_a_line_ends_the_relay() {
        let mut wire = Vec::new();
        frame::write(&mut wire, &vec![b' '; SOURCE_LINE]).unwrap();
        assert!(relay(&mut &wire[..], &Engine::default()).is_err());
    }
}
