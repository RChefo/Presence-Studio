//! Talk to the Discord client on this computer.
//!
//! `cargo run -p presence-discord --example probe -- <application id> [details text] [seconds]`
//!
//! Without a text it only connects and reports the result. With one, it shows that text on the
//! signed-in account for the given time (15 seconds by default) and clears it again.

use presence_core::Rendered;
use presence_discord::{Client, Event, Status};
use std::{
    sync::mpsc::channel,
    time::{Duration, Instant},
};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let Some(app_id) = args.first() else {
        return eprintln!("usage: probe <application id> [text] [seconds]");
    };
    let seconds = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(15);
    let (tx, rx) = channel();
    let start = Instant::now();
    let client = Client::start(move |e| drop(tx.send(e))).expect("start");
    client.set(
        app_id,
        args.get(1).map(|t| Rendered {
            details: Some(t.clone()),
            ..Default::default()
        }),
    );
    while let Ok(event) =
        rx.recv_timeout(Duration::from_secs(seconds).saturating_sub(start.elapsed()))
    {
        println!("{:>6} ms  {event:?}", start.elapsed().as_millis());
        let done = matches!(
            event,
            Event::Status(Status::AppIdRefused | Status::SignedOut | Status::Outdated)
        );
        if done || (args.len() < 2 && matches!(event, Event::Status(Status::Connected { .. }))) {
            break;
        }
    }
    drop(client);
    println!("{:>6} ms  stopped", start.elapsed().as_millis());
}
