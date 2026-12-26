mod mock;

use mock::{Peer, unique_path};
use presence_core::{Rendered, activity::RenderedImage};
use presence_discord::{Client, Event, Status, Timing};
use serde_json::json;
use std::{
    path::Path,
    sync::mpsc::{Receiver, channel},
    time::{Duration, Instant},
};

const APP: &str = "123456789012345678";
const MS: fn(u64) -> Duration = Duration::from_millis;

fn timing() -> Timing {
    Timing {
        search: MS(30),
        search_slow: MS(30),
        ready: MS(1500),
        reply: MS(400),
        retry: MS(30),
        signed_out: MS(50),
        refused: MS(80),
        updates: (100, 1000),
        handshakes: (100, 1000),
        ..Default::default()
    }
}

fn start(path: &Path, timing: Timing) -> (Client, Receiver<Event>) {
    let (tx, rx) = channel();
    let paths = vec![path.to_path_buf()];
    let c = Client::start_with(timing, move || paths.clone(), move |e| drop(tx.send(e))).unwrap();
    (c, rx)
}

fn text(s: &str) -> Option<Rendered> {
    Some(Rendered {
        details: Some(s.into()),
        ..Default::default()
    })
}

fn until(rx: &Receiver<Event>, mut f: impl FnMut(&Event) -> bool) -> Event {
    let end = Instant::now() + Duration::from_secs(5);
    loop {
        let e = rx
            .recv_timeout(end.saturating_duration_since(Instant::now()))
            .expect("event");
        if f(&e) {
            return e;
        }
    }
}

fn applied(s: &str) -> Event {
    Event::Applied {
        activity: text(s).map(Box::new),
        dropped: vec![],
    }
}

fn hidden() -> Event {
    Event::Applied {
        activity: None,
        dropped: vec![],
    }
}

fn refused(s: &str) -> Event {
    Event::Refused {
        activity: text(s).map(Box::new),
        message: "child fails".into(),
    }
}

fn connected(e: &Event) -> bool {
    matches!(e, Event::Status(Status::Connected { .. }))
}

#[test]
fn sends_changes_once_and_clears() {
    let path = unique_path();
    let (c, rx) = start(&path, timing());
    c.set(APP, text("one"));
    let mut p = Peer::ready(&path);
    assert_eq!(p.activity(), json!({ "type": 0, "details": "one" }));
    until(&rx, |e| *e == applied("one"));
    // The same state again must not produce traffic: the next command is the clear.
    c.set(APP, text("one"));
    std::thread::sleep(MS(50));
    c.set(APP, None);
    assert_eq!(p.activity(), json!(null));
    until(&rx, |e| *e == hidden());
}

#[test]
fn only_the_newest_state_follows_a_slow_reply() {
    let path = unique_path();
    let (c, _rx) = start(&path, timing());
    c.set(APP, text("first"));
    let mut p = Peer::ready(&path);
    let (_, first) = p.read().unwrap();
    for i in 0..50 {
        c.set(APP, text(&format!("burst {i}")));
    }
    std::thread::sleep(MS(50));
    p.send(
        1,
        &json!({ "cmd": "SET_ACTIVITY", "nonce": first["nonce"], "data": {} }),
    );
    assert_eq!(p.activity()["details"], "burst 49");
}

#[test]
fn updates_stay_within_the_limit() {
    let path = unique_path();
    let (c, _rx) = start(
        &path,
        Timing {
            updates: (3, 400),
            ..timing()
        },
    );
    c.set(APP, text("start"));
    let mut p = Peer::ready(&path);
    let begin = Instant::now();
    let mut times = Vec::new();
    for i in 0..7 {
        p.activity();
        times.push(begin.elapsed());
        c.set(APP, text(&format!("update {i}")));
    }
    for w in times.windows(4) {
        assert!(w[3] - w[0] >= MS(380), "{times:?}");
    }
}

#[test]
fn restores_the_presence_after_discord_restarts() {
    let path = unique_path();
    let (c, rx) = start(&path, timing());
    c.set(APP, text("kept"));
    let mut p = Peer::ready(&path);
    p.activity();
    drop(p);
    until(&rx, |e| *e == Event::Status(Status::Searching));
    let mut p = Peer::ready(&path);
    assert_eq!(p.activity()["details"], "kept");
}

#[test]
fn a_refused_activity_is_reported_and_not_repeated() {
    let path = unique_path();
    let (c, rx) = start(&path, timing());
    c.set(APP, text("bad"));
    let mut p = Peer::ready(&path);
    let (_, v) = p.read().unwrap();
    p.send(1, &json!({ "cmd": "SET_ACTIVITY", "evt": "ERROR", "nonce": v["nonce"], "data": { "code": 4000, "message": "child fails" } }));
    until(&rx, |e| *e == refused("bad"));
    std::thread::sleep(MS(100));
    c.set(APP, text("good"));
    assert_eq!(p.activity()["details"], "good");
}

#[test]
fn what_was_visible_before_a_refused_activity_goes_away() {
    let path = unique_path();
    let (c, rx) = start(&path, timing());
    c.set(APP, text("old"));
    let mut p = Peer::ready(&path);
    p.activity();
    until(&rx, |e| *e == applied("old"));
    c.set(APP, text("bad"));
    let (_, v) = p.read().unwrap();
    assert!(v["args"]["activity"]["details"] == "bad");
    // Without a nonce, as Discord answers when it cannot read a command.
    p.send(1, &json!({ "cmd": "SET_ACTIVITY", "evt": "ERROR", "nonce": null, "data": { "message": "child fails" } }));
    until(&rx, |e| *e == refused("bad"));
    assert_eq!(p.activity(), json!(null), "the old one is cleared");
    c.set(APP, text("good"));
    assert_eq!(p.activity()["details"], "good");
    until(&rx, |e| {
        assert_ne!(*e, hidden(), "clearing up is not worth a message");
        *e == applied("good")
    });
}

#[test]
fn hiding_does_not_wait_for_the_limit() {
    let path = unique_path();
    let (c, rx) = start(
        &path,
        Timing {
            updates: (2, 60_000),
            ..timing()
        },
    );
    c.set(APP, text("one"));
    let mut p = Peer::ready(&path);
    p.activity();
    until(&rx, |e| *e == applied("one"));
    c.set(APP, text("two"));
    p.activity();
    until(&rx, |e| *e == applied("two"));
    let t = Instant::now();
    c.set(APP, None);
    // A close frame, then the end of the connection.
    assert_eq!(p.read().map(|f| f.0).unwrap_or(2), 2);
    until(&rx, |e| *e == hidden());
    assert!(t.elapsed() < MS(1000));
    drop(p);
    let _p = Peer::ready(&path);
    until(&rx, connected);
}

#[test]
fn hiding_does_not_wait_for_a_slow_reply() {
    let path = unique_path();
    let (c, rx) = start(
        &path,
        Timing {
            reply: Duration::from_secs(60),
            hide: MS(100),
            ..timing()
        },
    );
    c.set(APP, text("one"));
    let mut p = Peer::ready(&path);
    p.read().unwrap(); // never answered
    c.set(APP, None);
    until(&rx, |e| *e == hidden());
    assert_eq!(p.read().map(|f| f.0).unwrap_or(2), 2);
}

#[test]
fn an_unknown_application_is_reported_and_retried() {
    let path = unique_path();
    let (c, rx) = start(&path, timing());
    c.set(APP, None);
    let mut p = Peer::accept(&path);
    p.read().unwrap();
    p.send(2, &json!({ "code": 4000, "message": "Invalid Client ID" }));
    until(&rx, |e| *e == Event::Status(Status::AppIdRefused));
    drop(p);
    // Discord says the same while it is offline, so a later attempt has to happen.
    let _p = Peer::ready(&path);
    until(&rx, connected);
}

#[test]
fn a_malformed_id_never_reaches_discord() {
    let path = unique_path();
    let (c, rx) = start(&path, timing());
    c.set("not-an-id", None);
    until(&rx, |e| *e == Event::Status(Status::AppIdRefused));
}

#[test]
fn changing_the_application_reconnects() {
    let path = unique_path();
    let (c, _rx) = start(&path, timing());
    c.set(APP, text("a"));
    let mut p = Peer::ready(&path);
    p.activity();
    c.set("876543210987654321", text("b"));
    assert!(
        p.read().is_err(),
        "the first connection closes, which removes its activity"
    );
    drop(p);
    let mut p = Peer::accept(&path);
    assert_eq!(p.read().unwrap().1["client_id"], "876543210987654321");
}

#[test]
fn split_frames_and_pings_are_handled() {
    let path = unique_path();
    let (c, rx) = start(&path, timing());
    c.set(APP, None);
    let mut p = Peer::accept(&path);
    p.read().unwrap();
    let ready = p.raw(
        1,
        json!({ "evt": "READY", "data": { "user": { "id": "1", "username": "é" } } })
            .to_string()
            .as_bytes(),
    );
    for chunk in ready.chunks(7) {
        p.write(chunk);
    }
    until(&rx, connected);
    p.send(3, &json!({ "n": 7 }));
    assert_eq!(p.read().unwrap(), (4, json!({ "n": 7 })));
}

#[test]
fn a_silent_peer_does_not_hang_the_client() {
    let path = unique_path();
    let (c, rx) = start(&path, timing());
    c.set(APP, text("x"));
    let mut p = Peer::ready(&path);
    p.read().unwrap(); // never answered
    until(&rx, |e| *e == Event::Status(Status::Searching));
    drop(p);
    Peer::ready(&path).activity();
}

#[test]
fn unknown_image_keys_are_reported() {
    let path = unique_path();
    let (c, rx) = start(&path, timing());
    let large = Some(RenderedImage {
        src: "typo".into(),
        ..Default::default()
    });
    let activity = Rendered {
        large,
        ..Default::default()
    };
    c.set(APP, Some(activity.clone()));
    let mut p = Peer::ready(&path);
    let (_, v) = p.read().unwrap();
    p.send(1, &json!({ "nonce": v["nonce"], "data": { "type": 0 } }));
    until(&rx, |e| {
        *e == Event::Applied {
            activity: Some(Box::new(activity.clone())),
            dropped: vec!["large_image"],
        }
    });
}

#[test]
fn stopping_is_quick_in_every_state() {
    let path = unique_path();
    let (c, _rx) = start(
        &path,
        Timing {
            search: Duration::from_secs(60),
            ..timing()
        },
    );
    c.set(APP, None);
    std::thread::sleep(MS(30));
    let t = Instant::now();
    drop(c);
    assert!(t.elapsed() < MS(200), "while searching");

    let (c, rx) = start(&path, timing());
    c.set(APP, None);
    let mut p = Peer::ready(&path);
    until(&rx, connected);
    let t = Instant::now();
    drop(c);
    assert!(t.elapsed() < MS(200), "while connected");
    assert_eq!(p.read().unwrap().0, 2);
}
