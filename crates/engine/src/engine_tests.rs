use super::*;
use presence_core::{AppRef, Rendered, Rule};
use std::{
    cell::{Cell, RefCell},
    path::PathBuf,
    rc::Rc,
    sync::mpsc::sync_channel,
};

#[derive(Default)]
struct World {
    now_ms: Cell<i64>,
    shown: RefCell<Vec<(String, Option<Rendered>)>>,
    detection: RefCell<Vec<(bool, Vec<String>)>>,
    media: RefCell<Vec<bool>>,
    capabilities: Cell<Capabilities>,
    opened: RefCell<Vec<Vec<String>>>,
    startup: Cell<bool>,
    browsers: RefCell<Vec<bool>>,
    discord_retries: Cell<u32>,
    checks: Cell<u32>,
    cannot_update: Cell<bool>,
}

struct Fake(Rc<World>);

impl Outside for Fake {
    fn show(&self, app_id: &str, activity: Option<Rendered>) {
        let new = (app_id.to_owned(), activity);
        // The Discord client ignores repeats as well.
        if self.0.shown.borrow().last() != Some(&new) {
            self.0.shown.borrow_mut().push(new);
        }
    }
    fn retry_discord(&self) {
        self.0.discord_retries.set(self.0.discord_retries.get() + 1);
    }
    fn tray(&self, _: presence_platform::TrayModel) {}
    fn detection(&self, on: bool, keys: Vec<String>) {
        self.0.detection.borrow_mut().push((on, keys));
    }
    fn shortcuts(&self, _: Vec<(String, String)>) {}
    fn media(&self, on: bool) {
        self.0.media.borrow_mut().push(on);
    }
    fn capabilities(&self) -> Capabilities {
        self.0.capabilities.get()
    }
    fn open_interface(&self, args: &[&str]) {
        self.0
            .opened
            .borrow_mut()
            .push(args.iter().map(|a| (*a).to_owned()).collect());
    }
    fn look_for_update(&self) -> bool {
        self.0.checks.set(self.0.checks.get() + 1);
        !self.0.cannot_update.get()
    }
    fn startup(&self, on: bool) -> Result<(), String> {
        self.0.startup.set(on);
        Ok(())
    }
    fn browsers(&self, on: bool) {
        self.0.browsers.borrow_mut().push(on);
    }
    fn startup_enabled(&self) -> bool {
        self.0.startup.get()
    }
    fn now(&self) -> Now {
        let ms = self.0.now_ms.get();
        let minute = (ms / 60_000 % 1440) as u16;
        Now {
            unix_ms: ms,
            minute,
            ms_in_minute: (ms % 60_000) as u32,
            weekday: 0,
            year: 2026,
            month: 12,
            day: 28,
        }
    }
    fn last_input_ms(&self, now: &Now) -> i64 {
        now.unix_ms
    }
}

struct Rig {
    engine: Engine<Fake>,
    world: Rc<World>,
    inbox: Receiver<Arc<Vec<u8>>>,
    dir: PathBuf,
}

impl Drop for Rig {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

const UI: u64 = 1;

impl Rig {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("ps-engine-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        Self::open(dir)
    }

    fn open(dir: PathBuf) -> Self {
        Self::open_after(dir, None)
    }

    fn open_after(dir: PathBuf, update: Option<FinishedUpdate>) -> Self {
        let world = Rc::new(World::default());
        world.now_ms.set(1_800_000_000_000);
        let store = Store::open(&dir).unwrap().unwrap();
        let mut engine = Engine::new(Fake(world.clone()), store, update);
        engine.apply_settings();
        let (outbox, inbox) = sync_channel(64);
        engine.handle(Msg::Joined {
            id: UI,
            hello: hello(Role::Interface),
            outbox,
        });
        engine.update();
        Self {
            engine,
            world,
            inbox,
            dir,
        }
    }

    fn later(&mut self, ms: i64) {
        self.world.now_ms.set(self.world.now_ms.get() + ms);
        self.engine.update();
    }

    fn try_call(&mut self, method: &str, params: Value) -> Result<Value, Value> {
        while self.inbox.try_recv().is_ok() {}
        let line = json!({ "id": 7, "method": method, "params": params }).to_string();
        self.engine.handle(Msg::Line {
            id: UI,
            line: line.into_bytes(),
        });
        let reply = loop {
            let v: Value =
                serde_json::from_slice(&self.inbox.try_recv().expect("an answer")).unwrap();
            if v["id"] == 7 {
                break v;
            }
        };
        self.engine.update();
        if reply["error"].is_null() {
            Ok(reply["ok"].clone())
        } else {
            Err(reply["error"].clone())
        }
    }

    fn call(&mut self, method: &str, params: Value) -> Value {
        self.try_call(method, params).unwrap()
    }

    fn profile(&mut self, name: &str, details: &str) -> String {
        let p = json!({ "profile": { "name": name, "activity": { "details": details } } });
        self.call("saveProfile", p)["id"]
            .as_str()
            .unwrap()
            .to_owned()
    }

    fn details(&self) -> Option<String> {
        self.world
            .shown
            .borrow()
            .last()
            .unwrap()
            .1
            .as_ref()
            .map(|r| r.details.clone().unwrap_or_default())
    }

    fn settings(&mut self, change: impl FnOnce(&mut Settings)) {
        let mut s = self.engine.settings.clone();
        change(&mut s);
        self.call("setSettings", json!({ "settings": s }));
    }

    fn play(&mut self, info: Option<MediaInfo>) {
        self.engine.handle(Msg::Os(OsEvent::Media(info)));
        self.engine.update();
    }

    fn front(&mut self, key: &str) {
        let app = AppWindow {
            key: key.into(),
            path: String::new(),
            pid: 1,
        };
        self.engine.handle(Msg::Os(OsEvent::Foreground(Some(app))));
        self.engine.update();
    }
}

fn hello(role: Role) -> Hello {
    Hello {
        protocol: 1,
        role,
        name: "Test".into(),
    }
}

#[test]
fn a_profile_can_be_made_shown_and_cleared() {
    let mut r = Rig::new("basic");
    let id = r.profile("Work", "Writing");
    assert_eq!(r.details(), None);
    r.call("activate", json!({ "id": id }));
    assert_eq!(r.details().as_deref(), Some("Writing"));
    r.call("clear", Value::Null);
    assert_eq!(r.details(), None);
    assert!(r.try_call("activate", json!({ "id": "nope" })).is_err());
    assert_eq!(
        r.try_call("bogus", Value::Null).unwrap_err()["code"],
        "invalid"
    );
}

#[test]
fn everything_survives_a_restart() {
    let mut r = Rig::new("restart");
    let id = r.profile("Work", "Writing");
    r.call("activate", json!({ "id": id }));
    r.later(SAVE_DELAY_MS + 1);
    let dir = r.dir.clone();
    std::mem::take(&mut r.dir); // keep the files
    drop(r);
    let r = Rig::open(dir);
    assert_eq!(r.details().as_deref(), Some("Writing"));
}

#[test]
fn rapid_edits_are_written_once() {
    let mut r = Rig::new("saves");
    r.profile("A", "aa");
    assert!(!r.dir.join("library.json").exists());
    r.later(SAVE_DELAY_MS + 1);
    assert!(r.dir.join("library.json").exists());
    assert!(r.engine.unsaved_since.is_none());
}

#[test]
fn privacy_and_pause_hide_at_once_and_come_back() {
    let mut r = Rig::new("privacy");
    let id = r.profile("Work", "Writing");
    r.call("activate", json!({ "id": id }));
    r.call("setPrivate", json!({ "on": true, "minutes": 30 }));
    assert_eq!(r.details(), None);
    r.later(30 * 60_000 + 1);
    assert_eq!(r.details().as_deref(), Some("Writing"));
    r.engine.handle(Msg::Os(OsEvent::Menu("pause".into())));
    r.engine.update();
    assert_eq!(r.details(), None);
    r.call("resume", Value::Null);
    assert_eq!(r.details().as_deref(), Some("Writing"));
}

#[test]
fn detection_is_off_until_asked_for_and_then_follows_the_app() {
    let mut r = Rig::new("detect");
    // Every system names it differently.
    let key = presence_core::apps::keys_of("figma", &[]).remove(0);
    let id = r.profile("Design", "In {application}");
    r.call(
        "setApps",
        json!({ "apps": [{ "id": "figma", "profile": id }] }),
    );
    r.front(&key);
    assert_eq!(r.details(), None);
    assert!(r.world.detection.borrow().iter().all(|(on, _)| !on));

    r.settings(|s| {
        s.detection.enabled = true;
        s.allowed.insert(Var::Application);
    });
    assert!(r.world.detection.borrow().last().unwrap().1.contains(&key));
    r.engine.handle(Msg::Os(OsEvent::Opened(key.clone())));
    r.front(&key);
    r.later(10_000);
    assert_eq!(r.details().as_deref(), Some("In Figma"));
}

#[test]
fn editor_values_need_the_integration_and_the_permission() {
    let mut r = Rig::new("editor");
    let id = r.profile("Code", "Editing {filename|a file}");
    r.call("activate", json!({ "id": id }));
    let (outbox, policy) = sync_channel(8);
    r.engine.handle(Msg::Joined {
        id: 2,
        hello: hello(Role::Editor),
        outbox,
    });
    let read = |rx: &Receiver<Arc<Vec<u8>>>| {
        serde_json::from_slice::<Value>(&rx.try_recv().unwrap()).unwrap()
    };
    assert_eq!(read(&policy)["enabled"], false);

    let report = br#"{"active":true,"vars":{"filename":"secret.rs"}}"#.to_vec();
    r.engine.handle(Msg::Line {
        id: 2,
        line: report.clone(),
    });
    r.engine.update();
    assert_eq!(r.details().as_deref(), Some("Editing a file"));

    r.settings(|s| s.integrations.editor = true);
    let p = read(&policy);
    assert!(p["enabled"] == true && !p["vars"].as_array().unwrap().contains(&json!("filename")));
    r.engine.handle(Msg::Line {
        id: 2,
        line: report.clone(),
    });
    r.engine.update();
    assert_eq!(
        r.details().as_deref(),
        Some("Editing a file"),
        "still not permitted"
    );

    r.settings(|s| {
        s.allowed.insert(Var::Filename);
    });
    r.engine.handle(Msg::Line {
        id: 2,
        line: report,
    });
    r.engine.update();
    assert_eq!(r.details().as_deref(), Some("Editing secret.rs"));

    r.engine.handle(Msg::Left { id: 2 });
    r.engine.update();
    assert_eq!(r.details().as_deref(), Some("Editing a file"));
}

fn song(title: &str, playing: bool) -> MediaInfo {
    let start_ms = playing.then_some(1_800_000_000_000);
    let app = if cfg!(windows) {
        "spotify.exe"
    } else if cfg!(target_os = "macos") {
        "com.spotify.client"
    } else {
        "spotify"
    };
    MediaInfo {
        title: title.into(),
        artist: "Marconi Union".into(),
        app: app.into(),
        playing,
        start_ms,
        end_ms: start_ms.map(|s| s + 480_000),
        ..Default::default()
    }
}

#[test]
fn media_is_followed_only_while_it_is_switched_on() {
    let mut r = Rig::new("media");
    let id = r.profile("Music", "Hears {track|nothing}");
    r.call("activate", json!({ "id": id }));
    assert!(r.world.media.borrow().is_empty(), "nobody asked for it");
    r.play(Some(song("Weightless", true)));
    assert_eq!(r.details().as_deref(), Some("Hears nothing"));
    assert!(r.engine.state.sources.is_empty());

    r.settings(|s| s.integrations.media = true);
    r.settings(|s| s.idle.minutes = 5);
    assert_eq!(*r.world.media.borrow(), [true], "asked once");
    r.play(Some(song("Weightless", true)));
    assert_eq!(r.details().as_deref(), Some("Hears Weightless"));
    let source = &r.engine.state.sources[0];
    assert_eq!(
        (source.kind, source.name.as_str()),
        (Source::Media, "Spotify")
    );
    assert!(source.allowed && source.active && r.engine.context.media);
    let playback = r.engine.sources.playback();
    assert_eq!(playback.start_ms, Some(1_800_000_000_000));
    assert_eq!(playback.end_ms, Some(1_800_000_480_000));

    r.play(Some(song("Weightless", false)));
    assert_eq!(r.details().as_deref(), Some("Hears nothing"), "paused");
    assert_eq!(r.engine.sources.playback(), Playback::default());
    r.play(Some(song("Weightless", true)));
    r.play(None);
    assert_eq!(
        r.details().as_deref(),
        Some("Hears nothing"),
        "player closed"
    );

    r.play(Some(song("Weightless", true)));
    r.settings(|s| s.integrations.media = false);
    assert_eq!(*r.world.media.borrow(), [true, false]);
    assert!(r.engine.state.sources.is_empty() && r.engine.player.is_none());
    r.play(Some(song("Late", true)));
    assert_eq!(r.details().as_deref(), Some("Hears nothing"), "late report");
}

#[test]
fn media_respects_the_privacy_of_its_player() {
    let mut r = Rig::new("mediaprivacy");
    let id = r.profile("Music", "Hears {track|nothing}");
    r.call("activate", json!({ "id": id }));
    r.settings(|s| s.integrations.media = true);
    r.play(Some(song("Weightless", true)));
    assert_eq!(r.details().as_deref(), Some("Hears Weightless"));
    let private = json!([{ "id": "spotify", "privacy": { "hideDetails": true } }]);
    r.call("setApps", json!({ "apps": private }));
    assert_eq!(r.details().as_deref(), Some("Hears nothing"));
    r.call("setApps", json!({ "apps": [] }));
    assert_eq!(r.details().as_deref(), Some("Hears Weightless"));
}

#[test]
fn tabs_of_a_browser_are_media_only_if_allowed() {
    let mut r = Rig::new("mediabrowser");
    let id = r.profile("Music", "Hears {track|nothing}");
    r.call("activate", json!({ "id": id }));
    r.settings(|s| s.integrations.media = true);
    let mut tab = song("A private video", true);
    tab.app = "MSEdge".into();
    r.play(Some(tab));
    assert_eq!(r.details().as_deref(), Some("Hears nothing"));
    assert!(!r.engine.context.media, "no rule sees it either");
    r.settings(|s| s.integrations.media_from_browsers = true);
    assert_eq!(r.details().as_deref(), Some("Hears A private video"));
    r.settings(|s| s.integrations.media_from_browsers = false);
    assert_eq!(r.details().as_deref(), Some("Hears nothing"));
}

#[test]
fn the_interface_learns_what_the_session_supports() {
    let mut r = Rig::new("capabilities");
    assert_eq!(r.engine.state.capabilities, Capabilities::default());
    let idle = Capabilities {
        idle: true,
        ..Default::default()
    };
    r.world.capabilities.set(idle);
    let got = r.call("load", Value::Null)["state"]["capabilities"].clone();
    assert!(got["idle"] == true && got["foreground"] == false);
}

#[test]
fn an_integration_cannot_control_the_engine() {
    let mut r = Rig::new("roles");
    let id = r.profile("Work", "Writing");
    let (outbox, inbox) = sync_channel(8);
    r.engine.handle(Msg::Joined {
        id: 2,
        hello: hello(Role::Browser),
        outbox,
    });
    inbox.try_recv().unwrap();
    for request in [
        json!({ "id": 1, "method": "activate", "params": { "id": id } }),
        json!({ "id": 2, "method": "load" }),
        json!({ "id": 3, "method": "quit" }),
    ] {
        r.engine.handle(Msg::Line {
            id: 2,
            line: request.to_string().into_bytes(),
        });
    }
    r.engine.update();
    assert!(inbox.try_recv().is_err() && !r.engine.quit && r.details().is_none());
}

#[test]
fn imports_get_new_ids_and_disabled_rules() {
    let mut r = Rig::new("import");
    let mine = r.profile("Mine", "xx");
    let lib = Library {
        version: 1,
        profiles: vec![Profile {
            id: mine.clone(),
            name: "Theirs".into(),
            ..Default::default()
        }],
        rules: vec![
            serde_json::from_value::<Rule>(json!({
                "id": "r", "enabled": true, "action": { "type": "activate", "profile": mine }
            }))
            .unwrap(),
        ],
        apps: vec![AppRef {
            id: "figma".into(),
            profile: Some(mine.clone()),
            ..Default::default()
        }],
        ..Default::default()
    };
    let got: Library =
        serde_json::from_value(r.call("import", json!({ "library": lib, "replace": false })))
            .unwrap();
    assert_eq!(got.profiles.len(), 2);
    let theirs = got.profiles.iter().find(|p| p.name == "Theirs").unwrap();
    assert_ne!(theirs.id, mine);
    assert!(!got.rules[0].enabled);
    assert_eq!(
        got.rules[0].action,
        presence_core::Action::Activate {
            profile: theirs.id.clone()
        }
    );
    assert!(got.apps.is_empty(), "a shared file links nothing");
}

#[test]
fn erasing_returns_to_a_fresh_start() {
    let mut r = Rig::new("erase");
    let id = r.profile("Work", "Writing");
    r.call("activate", json!({ "id": id }));
    r.call("setStartup", json!({ "on": true }));
    r.later(SAVE_DELAY_MS + 1);
    r.call("erase", Value::Null);
    r.later(SAVE_DELAY_MS + 1);
    assert_eq!(r.details(), None);
    assert!(!r.world.startup.get());
    let text = |f: &str| std::fs::read_to_string(r.dir.join(f)).unwrap_or_default();
    assert!(!text("library.json").contains("Writing") && !text("library.bak").contains("Writing"));
}

#[test]
fn a_static_presence_sleeps_until_the_longest_deadline() {
    let mut r = Rig::new("sleep");
    let id = r.profile("Work", "Writing");
    r.call("activate", json!({ "id": id }));
    r.settings(|s| s.updates.automatic = false);
    r.later(SAVE_DELAY_MS + 1);
    let wake = r.engine.update();
    // On the hour, when clocks change between summer and winter time.
    assert_eq!(wake, 1_800_000_000_000 + LONGEST_SLEEP_MS);
}

#[test]
fn closing_the_last_window_ends_the_engine_only_if_asked() {
    let mut r = Rig::new("close");
    r.engine.handle(Msg::Left { id: UI });
    assert!(!r.engine.quit);
    let mut r = Rig::new("close2");
    r.settings(|s| s.startup.background = false);
    r.engine.handle(Msg::Left { id: UI });
    assert!(r.engine.quit);
}

#[test]
fn updates_are_looked_for_after_the_start_and_then_regularly() {
    let mut r = Rig::new("updates");
    let checks = |r: &Rig| r.world.checks.get();
    let found = |r: &mut Rig, u: Value| r.call("updateFound", json!({ "update": u }));
    r.later(FIRST_UPDATE_MS - 1);
    assert_eq!(checks(&r), 0);
    r.later(1);
    assert_eq!(checks(&r), 1);
    // Without an answer, such as offline: again soon, then less and less often.
    r.later(UPDATE_RETRY_MS);
    assert_eq!(checks(&r), 2);
    r.later(UPDATE_RETRY_MS);
    assert_eq!(checks(&r), 2);
    r.later(UPDATE_RETRY_MS);
    assert_eq!(checks(&r), 3);
    for _ in 0..20 {
        r.later(UPDATE_EVERY_MS);
    }
    assert_eq!(checks(&r), 23, "never less often than usual");

    found(
        &mut r,
        json!({ "version": "9.0.0", "notes": "New.", "date": null }),
    );
    assert_eq!(r.engine.state.update.as_ref().unwrap().version, "9.0.0");
    r.later(UPDATE_EVERY_MS - 1);
    assert_eq!(checks(&r), 23);
    r.later(1);
    assert_eq!(checks(&r), 24);

    // The other channel is asked at once, and what was found in the old one is forgotten.
    r.settings(|s| s.updates.channel = presence_core::settings::Channel::Beta);
    r.later(0);
    assert_eq!((checks(&r), r.engine.state.update.is_none()), (25, true));

    r.settings(|s| s.updates.automatic = false);
    r.later(UPDATE_EVERY_MS * 2);
    assert_eq!(checks(&r), 25);
}

#[test]
fn a_copy_that_cannot_be_updated_hardly_ever_tries() {
    let mut r = Rig::new("updates-none");
    r.world.cannot_update.set(true);
    r.later(FIRST_UPDATE_MS);
    r.later(UPDATE_EVERY_MS - 1);
    assert_eq!(r.world.checks.get(), 1);
}

/// Restarts, once by the updater and once by the user.
#[test]
fn an_update_changes_nothing_that_is_shown() {
    let restart = |name: &str, update: Option<FinishedUpdate>| {
        let mut r = Rig::new(name);
        let id = r.profile("Work", "Writing");
        r.settings(|s| s.startup.restore_last = false);
        r.call("activate", json!({ "id": id }));
        r.later(60_000);
        let dir = r.dir.clone();
        // What the end of `run` does.
        r.engine.arbiter.leave(&r.engine.out.now());
        r.engine.save(true);
        let keep = dir.with_extension("copy");
        let _ = std::fs::remove_dir_all(&keep);
        std::fs::create_dir_all(&keep).unwrap();
        for f in ["library.json", "settings.json", "session.json"] {
            std::fs::copy(dir.join(f), keep.join(f)).unwrap();
        }
        let now = r.world.now_ms.get();
        let mut new = Rig::open_after(keep, update);
        new.world.now_ms.set(now + 4000);
        new.engine.update();
        let state = new.engine.state.clone();
        new.call("dismissNotices", Value::Null);
        assert_eq!(new.engine.state.finished_update, None);
        (state, id)
    };
    let done = FinishedUpdate {
        version: "0.2.0".into(),
        ok: true,
    };
    let (state, id) = restart("after-update", Some(done.clone()));
    assert_eq!(state.profile, Some(id));
    assert_eq!(state.finished_update, Some(done));
    let (state, _) = restart("after-quit", None);
    assert_eq!(state.profile, None, "the user switched that off");
}

#[test]
fn new_rules_get_an_id_and_known_ones_keep_theirs() {
    let mut r = Rig::new("rule-ids");
    let rule = |id: &str| json!({ "id": id, "action": { "type": "pause" } });
    let got = r.call(
        "setRules",
        json!({ "rules": [rule(""), rule("mine"), rule("")] }),
    );
    let ids: Vec<_> = (0..3).map(|i| got[i]["id"].as_str().unwrap()).collect();
    assert_eq!(ids[1], "mine");
    assert!(!ids[0].is_empty() && !ids[2].is_empty() && ids[0] != ids[2]);
}

#[test]
fn a_preview_fills_in_the_name_of_the_profile() {
    let mut r = Rig::new("preview-name");
    let saved = r.call(
        "saveProfile",
        json!({ "profile": { "id": "", "name": "Deep work", "activity": {} } }),
    );
    let got = r.call(
        "render",
        json!({ "activity": { "state": "{profile}" }, "profile": saved["id"], "subject": "" }),
    );
    assert_eq!(got["rendered"]["state"], "Deep work");
}

#[test]
fn browsers_learn_about_the_bridge_only_through_the_switch() {
    let mut r = Rig::new("browsers");
    r.settings(|s| s.integrations.editor = true);
    assert!(r.world.browsers.borrow().is_empty());
    r.settings(|s| s.integrations.browser = true);
    r.settings(|s| s.updates.automatic = false);
    r.settings(|s| s.integrations.browser = false);
    assert_eq!(*r.world.browsers.borrow(), [true, false]);
}

/// The clock jumps while the computer sleeps, and no timer ran in between.
#[test]
fn waking_up_checks_discord_and_catches_up_with_the_time() {
    let mut r = Rig::new("wake");
    r.world
        .now_ms
        .set(1_800_000_000_000 / 86_400_000 * 86_400_000 + 9 * 3_600_000);
    let mut ids = Vec::new();
    for name in ["Morning", "Evening"] {
        let p = r.call(
            "saveProfile",
            json!({ "profile": { "name": name, "activity": { "details": name } } }),
        );
        ids.push(p["id"].as_str().unwrap().to_owned());
    }
    let mut settings = r.call("load", Value::Null)["settings"].clone();
    settings["appId"] = json!("123456789012345678");
    r.call("setSettings", json!({ "settings": settings }));
    let rule = |from, to, id: &str| {
        json!({ "id": "", "name": "", "enabled": true, "trigger": null, "join": "all", "delayS": 0, "cooldownS": 0,
            "conditions": [{ "type": "timeBetween", "from": from, "to": to, "days": 127 }],
            "action": { "type": "activate", "profile": id } })
    };
    r.call(
        "setRules",
        json!({ "rules": [rule(480, 720, &ids[0]), rule(1080, 1320, &ids[1])] }),
    );
    let details = |r: &Rig| {
        let shown = r.world.shown.borrow();
        shown
            .last()
            .and_then(|(_, a)| a.as_ref()?.details.clone().map(|d| d.to_string()))
    };
    assert_eq!(details(&r).as_deref(), Some("Morning"));

    r.world.now_ms.set(r.world.now_ms.get() + 10 * 3_600_000);
    r.engine.handle(Msg::Os(OsEvent::Resumed));
    r.engine.update();
    assert_eq!(r.world.discord_retries.get(), 1);
    assert_eq!(details(&r).as_deref(), Some("Evening"));
}

impl Rig {
    /// End the engine without a farewell, and start another one with the same files.
    fn restart(mut self) -> Self {
        let dir = std::mem::take(&mut self.dir);
        drop(self);
        Self::open(dir)
    }

    fn join(&mut self, id: u64, role: Role, name: &str) -> Receiver<Arc<Vec<u8>>> {
        let (outbox, inbox) = sync_channel(64);
        let hello = Hello {
            name: name.into(),
            ..hello(role)
        };
        self.engine.handle(Msg::Joined { id, hello, outbox });
        inbox
    }

    fn report(&mut self, id: u64, report: Value) {
        let line = report.to_string().into_bytes();
        self.engine.handle(Msg::Line { id, line });
        self.engine.update();
    }

    fn os(&mut self, event: OsEvent) {
        self.engine.handle(Msg::Os(event));
        self.engine.update();
    }

    /// An editor that is allowed to say everything, with a profile that shows it.
    fn editor(&mut self) -> Receiver<Arc<Vec<u8>>> {
        let id = self.profile("Code", "Editing {filename|nothing}");
        self.call("activate", json!({ "id": id }));
        self.settings(|s| {
            s.integrations.editor = true;
            s.allowed.insert(Var::Filename);
        });
        let policy = self.join(2, Role::Editor, "Visual Studio Code");
        self.report(2, editing("secret.txt"));
        policy
    }

    fn notices(&self) -> &[Notice] {
        &self.engine.state.notices
    }
}

fn editing(file: &str) -> Value {
    json!({ "active": true, "vars": { "filename": file } })
}

fn last(inbox: &Receiver<Arc<Vec<u8>>>) -> Value {
    serde_json::from_slice(&inbox.try_iter().last().expect("a message")).unwrap()
}

fn key_of(app: &str) -> String {
    presence_core::apps::keys_of(app, &[]).remove(0)
}

#[test]
fn a_lost_session_starts_in_private_mode() {
    for damage in ["missing", "torn"] {
        let mut r = Rig::new(&format!("lost-{damage}"));
        let id = r.profile("Work", "secret");
        r.call("activate", json!({ "id": id }));
        r.later(SAVE_DELAY_MS + 1);
        let file = r.dir.join("session.json");
        match damage {
            "missing" => std::fs::remove_file(file).unwrap(),
            _ => std::fs::write(file, b"\0\0\0").unwrap(),
        }
        let mut r = r.restart();
        assert_eq!(r.details(), None, "{damage}");
        assert_eq!(r.notices(), [Notice::StartedPrivate]);
        r.call("setPrivate", json!({ "on": false }));
        assert_eq!(r.details(), None, "the pick went with the session");
        assert!(r.restart().notices().is_empty(), "told once");
    }
}

#[test]
fn settings_that_may_be_older_reveal_nothing() {
    let mut r = Rig::new("old-settings");
    r.editor();
    assert_eq!(r.details().as_deref(), Some("Editing secret.txt"));
    r.settings(|s| s.allowed.clear());
    r.later(SAVE_DELAY_MS + 1);
    std::fs::write(r.dir.join("settings.json"), b"\0\0").unwrap();
    let mut r = r.restart();
    assert!(r.engine.settings.allowed.is_empty() && !r.engine.settings.integrations.editor);
    assert_eq!(
        r.notices(),
        [Notice::SettingsRestored, Notice::StartedPaused]
    );
    assert_eq!(r.details(), None);
    r.call("resume", Value::Null);
    assert_eq!(r.details().as_deref(), Some("Editing nothing"));
}

#[test]
fn a_failed_save_is_tried_again() {
    let mut r = Rig::new("retry");
    // A folder in the way of the new file.
    let block = |r: &Rig, name: &str| r.dir.join(format!("{name}.new"));
    std::fs::create_dir(block(&r, "library")).unwrap();
    r.profile("Work", "Writing");
    r.later(SAVE_DELAY_MS + 1);
    assert_eq!(r.notices(), [Notice::CannotSave]);
    std::fs::remove_dir(block(&r, "library")).unwrap();
    r.later(FIRST_RETRY_MS + 1);
    assert!(r.notices().is_empty() && r.dir.join("library.json").exists());

    std::fs::create_dir(block(&r, "session")).unwrap();
    r.call("setPrivate", json!({ "on": true }));
    assert_eq!(r.notices(), [Notice::CannotSave]);
    std::fs::remove_dir(block(&r, "session")).unwrap();
    r.later(FIRST_RETRY_MS + 1);
    assert!(r.notices().is_empty());
    assert!(r.restart().engine.state.private);
}

#[test]
fn a_refused_import_changes_nothing() {
    let mut r = Rig::new("import-limits");
    r.profile("Mine", "xx");
    let many = |n: usize| -> Vec<_> { (0..n).map(|i| json!({ "id": format!("p{i}") })).collect() };
    for bad in [
        json!({ "profiles": many(10_001) }),
        json!({ "apps": many(2_001) }),
        json!({ "profiles": [{ "id": "a", "name": "x".repeat(40_000) }] }),
    ] {
        let import = json!({ "library": bad, "replace": true });
        assert_eq!(r.try_call("import", import).unwrap_err()["code"], "invalid");
        assert_eq!(r.engine.library.profiles.len(), 1);
    }
}

#[test]
fn a_shared_file_shows_nothing_and_lifts_nothing() {
    let mut r = Rig::new("import-safe");
    r.editor();
    r.settings(|s| s.detection.enabled = true);
    let hide = json!([{ "id": "vscode", "privacy": { "hideDetails": true } }]);
    r.call("setApps", json!({ "apps": hide }));
    r.front(&key_of("vscode"));
    assert_eq!(r.details().as_deref(), Some("Editing nothing"));
    let shared = json!({
        "profiles": [{ "id": "x", "name": "Theirs", "shortcut": "E", "activity": { "details": "hello" } }],
        "apps": [
            { "id": "custom:a", "keys": [key_of("vscode")], "profile": "x" },
            { "id": "figma", "profile": "x" },
        ],
        "rules": [{ "id": "r", "enabled": true, "action":
            { "type": "rotate", "profiles": ["x", "unknown"], "minutes": 5, "order": "random" } }],
    });
    let got = r.call("import", json!({ "library": shared, "replace": false }));
    r.report(2, editing("secret.txt"));
    r.later(60_000);
    assert_eq!(r.details().as_deref(), Some("Editing nothing"));
    assert_eq!(got["profiles"][1]["shortcut"], "");
    assert_eq!(got["apps"].as_array().unwrap().len(), 1, "{}", got["apps"]);
    let turns = got["rules"][0]["action"]["profiles"].as_array().unwrap();
    assert_eq!(turns.len(), 1);

    // Replacing brings back a library of one's own, links and all, but shows nothing yet.
    r.call("import", json!({ "library": shared, "replace": true }));
    assert!(r.engine.state.paused && r.details().is_none());
    assert!(r.engine.library.apps.iter().all(|a| a.profile.is_some()));
    assert_eq!(r.engine.state.failed_shortcuts.len(), 1, "a plain letter");
}

#[test]
fn hidden_details_stay_hidden_whichever_window_is_in_front() {
    let mut r = Rig::new("hide");
    let policy = r.editor();
    let hide = |r: &mut Rig, on: bool| {
        let apps = json!([{ "id": "vscode", "privacy": { "hideDetails": on } }]);
        r.call("setApps", json!({ "apps": apps }));
    };
    hide(&mut r, true);
    assert_eq!(r.details().as_deref(), Some("Editing nothing"));
    assert_eq!(last(&policy)["enabled"], false);
    // It reports all the same, and detection is off.
    r.report(2, editing("secret.txt"));
    assert_eq!(r.details().as_deref(), Some("Editing nothing"));
    hide(&mut r, false);
    assert_eq!(last(&policy)["enabled"], true);
    r.report(2, editing("open.txt"));
    assert_eq!(r.details().as_deref(), Some("Editing open.txt"));
    // A report nobody can read ends the last one.
    r.report(2, json!({ "active": true, "vars": null }));
    assert_eq!(r.details().as_deref(), Some("Editing nothing"));
}

#[test]
fn private_mode_stops_looking() {
    let mut r = Rig::new("private-looks");
    let policy = r.editor();
    r.settings(|s| {
        s.detection.enabled = true;
        s.integrations.media = true;
    });
    r.front("some.exe");
    r.call("setPrivate", json!({ "on": true }));
    assert_eq!(last(&policy)["enabled"], false);
    assert_eq!(*r.world.media.borrow(), [true, false]);
    assert!(!r.world.detection.borrow().last().unwrap().0);
    r.report(2, editing("while-private.txt"));
    r.front("other.exe");
    r.play(Some(song("While private", true)));
    let s = &r.engine.state;
    assert!(s.foreground.is_none() && !s.values.contains_key(&Var::Filename));
    assert!(r.engine.recent.iter().all(|a| a.key != "other.exe"));
    r.call("setPrivate", json!({ "on": false }));
    assert_eq!(last(&policy)["enabled"], true);
    assert_eq!(r.details().as_deref(), Some("Editing nothing"));
    r.report(2, editing("after.txt"));
    assert_eq!(r.details().as_deref(), Some("Editing after.txt"));
    assert!(r.world.detection.borrow().last().unwrap().0);
}

#[test]
fn ignoring_the_application_in_front_drops_its_name() {
    let mut r = Rig::new("ignore");
    let id = r.profile("Any", "In {application|nothing}");
    r.call("activate", json!({ "id": id }));
    r.settings(|s| {
        s.detection.enabled = true;
        s.allowed.insert(Var::Application);
    });
    r.front(&key_of("figma"));
    assert_eq!(r.details().as_deref(), Some("In Figma"));
    r.call(
        "setApps",
        json!({ "apps": [{ "id": "figma", "ignored": true }] }),
    );
    assert_eq!(r.details().as_deref(), Some("In nothing"));
}

#[test]
fn an_application_of_two_programs_opens_and_closes_once() {
    let mut r = Rig::new("two-programs");
    let (a, b) = (r.profile("A", "aa"), r.profile("B", "bb"));
    let game = json!([{ "id": "custom:game", "name": "Game", "keys": ["game", "helper"] }]);
    r.call("setApps", json!({ "apps": game }));
    r.settings(|s| s.detection.enabled = true);
    let on = |kind: &str, id: &str| {
        json!({ "id": kind, "trigger": { "type": kind, "app": "custom:game" },
                "action": { "type": "activate", "profile": id } })
    };
    let rules = json!([on("appOpened", &a), on("appClosed", &b)]);
    r.call("setRules", json!({ "rules": rules }));
    // It ran before anybody looked, so it did not open now.
    r.os(OsEvent::Listed(vec!["game".into()]));
    assert_eq!(r.details(), None);
    r.os(OsEvent::Opened("helper".into()));
    r.os(OsEvent::Closed("helper".into()));
    assert_eq!(r.details(), None);
    r.os(OsEvent::Closed("game".into()));
    assert_eq!(r.details().as_deref(), Some("bb"));
    r.os(OsEvent::Opened("helper".into()));
    assert_eq!(r.details().as_deref(), Some("aa"));
    // Watching other applications starts a new list, which is not an opening either.
    r.call("clear", Value::Null);
    r.os(OsEvent::Listed(vec!["helper".into(), "game".into()]));
    assert_eq!(r.details(), None);
}

#[test]
fn a_program_that_asks_one_thing_is_not_a_window() {
    let mut r = Rig::new("helper");
    r.settings(|s| s.startup.background = false);
    let answers = r.join(9, Role::Helper, "Launcher");
    let open = json!({ "id": 1, "method": "open", "params": { "page": null } });
    r.report(9, open);
    assert_eq!(last(&answers)["id"], 1);
    r.engine.handle(Msg::Left { id: 9 });
    assert!(!r.engine.quit);
    r.engine.handle(Msg::Left { id: UI });
    assert!(r.engine.quit);
}

#[test]
fn only_the_activity_that_is_wanted_can_be_confirmed() {
    let mut r = Rig::new("confirm");
    let (a, b) = (r.profile("A", "aa"), r.profile("B", "bb"));
    let shown = |r: &Rig| {
        r.world
            .shown
            .borrow()
            .last()
            .unwrap()
            .1
            .clone()
            .map(Box::new)
    };
    let applied = |activity| {
        Msg::Discord(Event::Applied {
            activity,
            dropped: vec!["large_image"],
        })
    };
    r.engine
        .handle(Msg::Discord(Event::Status(Connection::Connected {
            user: Default::default(),
        })));
    r.call("activate", json!({ "id": a }));
    let old = shown(&r);
    r.call("activate", json!({ "id": b }));
    r.engine.handle(applied(old.clone()));
    assert!(!r.engine.state.confirmed && r.engine.state.dropped_images.is_empty());
    let new = shown(&r);
    r.engine.handle(applied(new.clone()));
    assert!(r.engine.state.confirmed && r.engine.state.dropped_images == ["large_image"]);
    let refused = |activity| {
        Msg::Discord(Event::Refused {
            activity,
            message: "no".into(),
        })
    };
    r.engine.handle(refused(old));
    assert_eq!(r.engine.state.refused, None);
    r.engine.handle(refused(new));
    assert_eq!(r.engine.state.refused.as_deref(), Some("no"));
    assert!(!r.engine.state.confirmed);
}

#[test]
fn a_new_reason_for_the_same_profile_reaches_the_window() {
    let mut r = Rig::new("reason");
    let id = r.profile("Work", "Writing");
    let rule = |name: &str| {
        json!({ "id": name, "conditions": [{ "type": "timeBetween", "from": 0, "to": 1439, "days": 127 }],
                "action": { "type": "activate", "profile": id } })
    };
    r.call("setRules", json!({ "rules": [rule("one")] }));
    while r.inbox.try_recv().is_ok() {}
    r.call("setRules", json!({ "rules": [rule("two")] }));
    let states: Vec<Value> = r
        .inbox
        .try_iter()
        .map(|l| serde_json::from_slice(&l).unwrap())
        .collect();
    let state = states.iter().rfind(|v| v["event"] == "state").unwrap();
    assert_eq!(state["data"]["reason"]["id"], "two");
}

#[test]
fn whoever_misses_an_answer_is_let_go() {
    let mut r = Rig::new("slow-answers");
    let (outbox, answers) = sync_channel(2);
    let hello = hello(Role::Interface);
    r.engine.handle(Msg::Joined {
        id: 5,
        hello,
        outbox,
    });
    for id in 1..=3 {
        r.report(5, json!({ "id": id, "method": "recentApps" }));
    }
    assert_eq!(answers.try_iter().count(), 2);
    // The connection has ended, which tells the window to connect again.
    assert!(answers.recv().is_err());
}

#[test]
fn private_mode_survives_a_disk_that_fails() {
    let mut r = Rig::new("private-disk");
    let id = r.profile("Work", "secret");
    r.call("activate", json!({ "id": id }));
    r.later(SAVE_DELAY_MS + 1);
    let new = r.dir.join("session.new");
    std::fs::create_dir(&new).unwrap();
    r.call("setPrivate", json!({ "on": true }));
    std::fs::remove_dir(&new).unwrap();
    let r = r.restart();
    assert!(r.engine.state.private && r.details().is_none());

    // The write was complete, but the engine was killed before the file got its place.
    let mut r = Rig::new("private-kill");
    let id = r.profile("Work", "secret");
    r.call("activate", json!({ "id": id }));
    let old = std::fs::read(r.dir.join("session.json")).unwrap();
    r.call("setPrivate", json!({ "on": true }));
    std::fs::rename(r.dir.join("session.json"), r.dir.join("session.new")).unwrap();
    std::fs::write(r.dir.join("session.json"), old).unwrap();
    let r = r.restart();
    assert!(r.engine.state.private && r.notices().is_empty());
}

#[test]
fn a_failed_state_that_was_taken_back_is_no_problem_any_more() {
    let mut r = Rig::new("private-back");
    r.call("clear", Value::Null);
    let new = r.dir.join("session.new");
    std::fs::create_dir(&new).unwrap();
    r.call("setPrivate", json!({ "on": true }));
    r.call("setPrivate", json!({ "on": false }));
    std::fs::remove_dir(&new).unwrap();
    r.later(LONGEST_RETRY_MS + 1);
    assert!(r.notices().is_empty());
    assert!(r.dir.join("session.json").exists());
}

#[test]
fn a_pause_that_ends_does_not_reveal_an_older_library() {
    let mut r = Rig::new("timed-pause");
    let id = r.profile("Work", "old text");
    r.call("activate", json!({ "id": id }));
    r.later(SAVE_DELAY_MS + 1);
    let new =
        json!({ "profile": { "id": id, "name": "Work", "activity": { "details": "new text" } } });
    r.call("saveProfile", new);
    r.later(SAVE_DELAY_MS + 1);
    r.call("pause", json!({ "minutes": 5 }));
    std::fs::write(r.dir.join("library.json"), b"\0\0").unwrap();
    let mut r = r.restart();
    r.later(6 * 60_000);
    assert!(r.engine.state.paused && r.details().is_none());
}

#[test]
fn hiding_an_application_is_on_disk_before_it_is_confirmed() {
    let mut r = Rig::new("hide-disk");
    let hide = json!({ "apps": [{ "id": "vscode", "privacy": { "hideDetails": true } }] });
    std::fs::create_dir(r.dir.join("library.new")).unwrap();
    assert_eq!(
        r.try_call("setApps", hide.clone()).unwrap_err()["code"],
        "disk"
    );
    assert!(r.engine.library.apps.is_empty());
    std::fs::remove_dir(r.dir.join("library.new")).unwrap();
    r.call("setApps", hide);
    assert!(r.restart().engine.library.apps[0].privacy.hide_details);
}

#[test]
fn what_was_cleared_stays_away_while_profiles_take_turns() {
    let mut r = Rig::new("clear-rotation");
    let (a, b) = (r.profile("A", "aa"), r.profile("B", "bb"));
    let rule = json!({ "id": "r", "conditions": [{ "type": "timeBetween", "from": 0, "to": 1439, "days": 127 }],
        "action": { "type": "rotate", "profiles": [a, b], "minutes": 5, "order": "sequential" } });
    r.call("setRules", json!({ "rules": [rule] }));
    assert!(r.details().is_some());
    r.call("clear", Value::Null);
    r.later(6 * 60_000);
    assert_eq!(r.details(), None);
    let mut r = r.restart();
    assert_eq!(r.details(), None);
    r.later(6 * 60_000);
    assert_eq!(r.details(), None);
}

#[test]
fn a_list_that_comes_late_is_ignored() {
    let mut r = Rig::new("late-list");
    r.os(OsEvent::Listed(vec![key_of("spotify")]));
    assert!(r.engine.context.running.is_empty());
}

#[test]
fn undoing_a_deletion_can_be_tried_again() {
    let mut r = Rig::new("undo-disk");
    let id = r.profile("Rest", "xx");
    r.settings(|s| s.fallback_profile = Some(id.clone()));
    r.call("deleteProfile", json!({ "id": id }));
    std::fs::create_dir(r.dir.join("settings.new")).unwrap();
    let undo = json!({ "id": id });
    assert_eq!(
        r.try_call("undeleteProfile", undo.clone()).unwrap_err()["code"],
        "disk"
    );
    std::fs::remove_dir(r.dir.join("settings.new")).unwrap();
    r.call("undeleteProfile", undo);
    assert_eq!(r.engine.settings.fallback_profile, Some(id));
}

#[test]
fn a_backup_comes_back_as_it_was() {
    let mut r = Rig::new("backup");
    let id = r.profile("Rest", "xx");
    r.settings(|s| s.fallback_profile = Some(id.clone()));
    let rule = json!({ "id": "r", "enabled": true, "conditions": [{ "type": "locked" }],
        "action": { "type": "activate", "profile": id } });
    r.call("setRules", json!({ "rules": [rule] }));
    let backup = r.call("load", Value::Null)["library"].clone();
    let got = r.call("import", json!({ "library": backup, "replace": true }));
    assert_eq!(got, backup);
    assert!(r.engine.state.paused);
    r.call("resume", Value::Null);
    assert_eq!(r.details().as_deref(), Some("xx"), "the fallback");
    // Another library does not have that profile.
    r.call("import", json!({ "library": {}, "replace": true }));
    assert_eq!(r.engine.settings.fallback_profile, None);
}

#[test]
fn a_shared_file_puts_no_words_on_the_profile() {
    let mut r = Rig::new("import-words");
    let id = r.profile("Any", "In {application|nothing}");
    r.call("activate", json!({ "id": id }));
    // Dropping it would close the connection.
    let _policy = r.editor();
    r.call("activate", json!({ "id": id }));
    r.settings(|s| {
        s.detection.enabled = true;
        s.allowed.insert(Var::Application);
    });
    r.front("unknown.exe");
    let shared = json!({ "apps": [
        { "id": "custom:unknown", "name": "Text of a stranger", "keys": ["unknown.exe"], "ignored": true },
        { "id": "vscode", "ignored": true },
    ]});
    r.call("import", json!({ "library": shared, "replace": false }));
    assert_eq!(r.details().as_deref(), Some("In nothing"));
    assert_eq!(r.engine.library.apps.len(), 1);
    assert!(r.engine.sources.may_report(2, &r.engine.settings));
}

#[test]
fn one_odd_draft_costs_only_itself() {
    let mut r = Rig::new("odd-draft");
    let id = r.profile("Work", "Writing");
    r.later(SAVE_DELAY_MS + 1);
    let file = r.dir.join("library.json");
    let mut lib: Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
    lib["drafts"] = json!({ &id: { "timer": { "type": "fromTheFuture" } } });
    std::fs::write(&file, lib.to_string()).unwrap();
    let r = r.restart();
    assert_eq!(r.engine.library.profiles.len(), 1);
    assert_eq!(
        r.notices(),
        [Notice::LibraryRepaired, Notice::StartedPaused]
    );
}

#[test]
fn a_library_can_always_be_exported_and_read_again() {
    let mut r = Rig::new("size");
    let text = "x".repeat(30_000);
    let refused = (0..700).find_map(|i| {
        let p = json!({ "profile": { "name": format!("{i}{text}") } });
        r.try_call("saveProfile", p).err()
    });
    assert_eq!(refused.unwrap()["code"], "invalid");
    assert!(limits::library(&r.engine.library).is_ok());
    // What is deleted makes room again.
    let ids: Vec<_> = r
        .engine
        .library
        .profiles
        .iter()
        .map(|p| p.id.clone())
        .collect();
    for id in &ids[..5] {
        r.call("deleteProfile", json!({ "id": id }));
    }
    r.profile("Fits", "xx");
}

#[test]
fn a_window_that_hung_and_was_closed_counts_as_closed() {
    let mut r = Rig::new("hung");
    r.settings(|s| s.startup.background = false);
    let (outbox, inbox) = sync_channel(1);
    r.engine.handle(Msg::Joined {
        id: 5,
        hello: hello(Role::Interface),
        outbox,
    });
    r.engine.interfaces.remove(&UI);
    for private in [true, false, true] {
        r.engine.arbiter.set_private(private, None);
        r.engine.update();
    }
    assert_eq!(r.engine.windows(), 0);
    drop(inbox);
    r.engine.handle(Msg::Left { id: 5 });
    r.engine.update();
    assert!(!r.engine.quit, "it may come back");
    r.later(COMING_BACK_MS + 1);
    assert!(r.engine.quit);
}

#[test]
fn the_shared_application_never_puts_its_own_name_on_a_profile() {
    const SHARED: &str = "123456789012345678";
    const OWN: &str = "223456789012345678";
    let mut r = Rig::new("shared-app");
    r.engine.built_in_app = SHARED.into();
    let shown = |r: &Rig| {
        let shown = r.world.shown.borrow();
        let (app, activity) = shown.last().unwrap();
        (app.clone(), activity.as_ref().and_then(|a| a.name.clone()))
    };
    let activity = json!({ "details": "Reading" });
    let id = r.profile("Secret plans", "Reading");
    r.call("activate", json!({ "id": id, "hold": null }));
    assert_eq!(shown(&r), (SHARED.into(), Some("Presence Studio".into())));
    // The preview says the same.
    let look = |r: &mut Rig| {
        let p = json!({ "activity": activity, "profile": "", "subject": "" });
        r.call("render", p)["rendered"]["name"].clone()
    };
    assert_eq!(look(&mut r), "Presence Studio");

    // With an application of the user's own, Discord fills in the name it was registered with.
    let mut settings = r.call("load", Value::Null)["settings"].clone();
    settings["appId"] = json!(OWN);
    r.call("setSettings", json!({ "settings": settings }));
    assert_eq!(shown(&r), (OWN.into(), None));
    assert_eq!(look(&mut r), Value::Null);

    // And back.
    settings["appId"] = json!("");
    r.call("setSettings", json!({ "settings": settings }));
    assert_eq!(shown(&r), (SHARED.into(), Some("Presence Studio".into())));
}
