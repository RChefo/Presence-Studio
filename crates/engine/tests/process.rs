//! Runs the real program with its own data directory.

use presence_link::{Hello, PROTOCOL, Reader, Role, Writer, connect_within, endpoint_file};
use serde_json::{Value, json};
use std::{
    path::{Path, PathBuf},
    process::{Child, Command},
    time::{Duration, Instant},
};

struct Running {
    child: Child,
    dir: PathBuf,
}

fn start(dir: &Path) -> Child {
    Command::new(env!("CARGO_BIN_EXE_presence-engine"))
        .arg("--background")
        .env("PRESENCE_STUDIO_DIR", dir)
        .spawn()
        .unwrap()
}

impl Running {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("ps-process-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        Self {
            child: start(&dir),
            dir,
        }
    }

    fn link(&self) -> (Reader, Writer) {
        let hello = Hello {
            protocol: PROTOCOL,
            role: Role::Interface,
            name: "Test".into(),
        };
        connect_within(&self.dir, &hello, Duration::from_secs(10)).unwrap()
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn call(link: &mut (Reader, Writer), id: u64, method: &str, params: Value) -> Value {
    link.1
        .send(&json!({ "id": id, "method": method, "params": params }))
        .unwrap();
    loop {
        let v: Value = link.0.receive().unwrap().expect("the engine is alive");
        if v["id"] == id {
            return v["ok"].clone();
        }
    }
}

fn wait_for_exit(child: &mut Child) -> bool {
    let end = Instant::now() + Duration::from_secs(10);
    while Instant::now() < end {
        if child.try_wait().unwrap().is_some() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    false
}

#[test]
fn starts_answers_and_quits_cleanly() {
    let mut e = Running::new("life");
    let mut link = e.link();
    let all = call(&mut link, 1, "load", Value::Null);
    assert_eq!(all["state"]["version"], env!("CARGO_PKG_VERSION"));
    assert_eq!(all["settings"]["detection"]["enabled"], false);
    let p = call(
        &mut link,
        2,
        "saveProfile",
        json!({ "profile": { "name": "Kept" } }),
    );
    assert!(p["id"].is_string());

    // A second start finds the first and leaves.
    let mut second = start(&e.dir);
    assert!(wait_for_exit(&mut second));
    assert!(e.child.try_wait().unwrap().is_none());

    // The installer's way to stop it. Unsaved changes are written first.
    let status = Command::new(env!("CARGO_BIN_EXE_presence-engine"))
        .arg("--quit")
        .env("PRESENCE_STUDIO_DIR", &e.dir)
        .status();
    assert!(status.unwrap().success());
    assert!(wait_for_exit(&mut e.child));
    assert!(
        std::fs::read_to_string(e.dir.join("library.json"))
            .unwrap()
            .contains("Kept")
    );
    assert!(!endpoint_file(&e.dir).exists());
}

#[test]
fn a_killed_engine_can_start_again() {
    let mut e = Running::new("kill");
    drop(e.link());
    e.child.kill().unwrap();
    e.child.wait().unwrap();
    e.child = start(&e.dir);
    assert!(call(&mut e.link(), 1, "load", Value::Null)["state"].is_object());
}

#[test]
fn nonsense_from_a_client_changes_nothing() {
    let e = Running::new("nonsense");
    let mut bad = e.link();
    for junk in [
        &b"\xff\xfe\n"[..],
        b"{}\n",
        b"[[[[\n",
        b"{\"id\":1,\"method\":\"saveProfile\",\"params\":{\"profile\":7}}\n",
    ] {
        bad.1.raw(junk).unwrap();
    }
    drop(bad);
    assert!(
        call(&mut e.link(), 1, "load", Value::Null)["library"]["profiles"]
            .as_array()
            .unwrap()
            .is_empty()
    );
}

#[test]
fn many_connections_come_and_go() {
    let e = Running::new("many");
    for i in 0..200 {
        assert!(call(&mut e.link(), i, "recentApps", Value::Null).is_array());
    }
}
