//! Runs the real program between a pretend browser and a real engine.
//!
//! The engine gets its own data directory and is told that Discord is nowhere, so it never
//! touches the user's.

use presence_link::{Hello, PROTOCOL, Reader, Role, Server, Writer, connect_within, endpoint_file};
use serde_json::{Value, json};
use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        OnceLock,
        mpsc::{Receiver, channel},
    },
    thread,
    time::{Duration, Instant},
};

const PATIENCE: Duration = Duration::from_secs(15);

/// `PRESENCE_BRIDGE` names the program when these tests run on another machine.
fn bridge_program() -> PathBuf {
    std::env::var_os("PRESENCE_BRIDGE").map_or_else(
        || env!("CARGO_BIN_EXE_presence-bridge").into(),
        PathBuf::from,
    )
}

/// `PRESENCE_ENGINE` names a finished engine. Otherwise Cargo builds one next to the bridge.
fn engine_program() -> &'static Path {
    static PATH: OnceLock<PathBuf> = OnceLock::new();
    PATH.get_or_init(|| {
        if let Some(p) = std::env::var_os("PRESENCE_ENGINE") {
            return p.into();
        }
        let bridge = bridge_program();
        let bin = bridge.parent().unwrap();
        let mut cargo = Command::new(env!("CARGO"));
        cargo
            .args(["build", "--package", "presence-engine", "--target-dir"])
            .arg(bin.parent().unwrap());
        if !cfg!(debug_assertions) {
            cargo.arg("--release");
        }
        assert!(
            cargo.status().unwrap().success(),
            "the engine does not build"
        );
        bin.join(format!("presence-engine{}", std::env::consts::EXE_SUFFIX))
    })
}

struct Dir(PathBuf);

impl Dir {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("ps-bridge-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }
}

impl Drop for Dir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

struct Engine(Child);

impl Engine {
    fn start(dir: &Dir) -> Self {
        let mut c = Command::new(engine_program());
        c.arg("--background")
            .env("PRESENCE_STUDIO_DIR", &dir.0)
            .env("PRESENCE_STUDIO_DISCORD", "none");
        Self(c.spawn().unwrap())
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// The desktop application's side of the engine.
struct Interface {
    link: (Reader, Writer),
    id: u64,
}

impl Interface {
    fn new(dir: &Dir) -> Self {
        let hello = Hello {
            protocol: PROTOCOL,
            role: Role::Interface,
            name: "Test".into(),
        };
        Self {
            link: connect_within(&dir.0, &hello, PATIENCE).unwrap(),
            id: 0,
        }
    }

    fn call(&mut self, method: &str, params: Value) -> Value {
        self.id += 1;
        self.link
            .1
            .send(&json!({ "id": self.id, "method": method, "params": params }))
            .unwrap();
        loop {
            let v: Value = self.link.0.receive().unwrap().expect("the engine is alive");
            if v["id"] == self.id {
                assert!(v["error"].is_null(), "{method}: {v}");
                return v["ok"].clone();
            }
        }
    }

    /// Allow the browser to report `site`, with every variable.
    fn allow(&mut self, site: &str, on: bool) {
        let mut settings = self.call("load", Value::Null)["settings"].clone();
        settings["integrations"]["browser"] = json!(on);
        settings["integrations"]["sites"] = json!({ site: true });
        settings["allowed"] = json!(["website", "page"]);
        self.call("setSettings", json!({ "settings": settings }));
    }

    fn sources(&mut self) -> Value {
        self.call("load", Value::Null)["state"]["sources"].clone()
    }

    fn wait_for_values(&mut self, want: &Value) {
        let end = Instant::now() + PATIENCE;
        loop {
            let values = self.call("load", Value::Null)["state"]["values"].clone();
            if want
                .as_object()
                .unwrap()
                .iter()
                .all(|(k, v)| &values[k] == v)
            {
                return;
            }
            assert!(Instant::now() < end, "expected {want}, got {values}");
            thread::sleep(Duration::from_millis(20));
        }
    }
}

/// The browser's side of the bridge.
struct Bridge {
    child: Child,
    input: Option<ChildStdin>,
    output: Receiver<Value>,
}

impl Bridge {
    fn start(dir: &Dir) -> Self {
        let mut child = Command::new(bridge_program())
            .args([
                "chrome-extension://mgaengbkaaholmbllagcmdjkcbhfdfeg/",
                "--parent-window=0",
            ])
            .env("PRESENCE_STUDIO_DIR", &dir.0)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut out = child.stdout.take().unwrap();
        let (tx, output) = channel();
        thread::spawn(move || {
            let mut head = [0; 4];
            while out.read_exact(&mut head).is_ok() {
                let mut body = vec![0; u32::from_ne_bytes(head) as usize];
                out.read_exact(&mut body).unwrap();
                if tx.send(serde_json::from_slice(&body).unwrap()).is_err() {
                    break;
                }
            }
        });
        let input = child.stdin.take();
        let mut bridge = Self {
            child,
            input,
            output,
        };
        bridge.send(&json!({ "name": "Test Browser" }));
        bridge
    }

    fn send(&mut self, v: &Value) {
        let body = v.to_string().into_bytes();
        let input = self.input.as_mut().unwrap();
        input.write_all(&(body.len() as u32).to_ne_bytes()).unwrap();
        input.write_all(&body).unwrap();
        input.flush().unwrap();
    }

    fn next(&self) -> Value {
        self.output
            .recv_timeout(PATIENCE)
            .expect("a message from the bridge")
    }

    fn expect_state(&self, state: &str) {
        assert_eq!(self.next(), json!({ "event": "engine", "state": state }));
    }

    fn exits(&mut self) -> bool {
        let end = Instant::now() + PATIENCE;
        while Instant::now() < end {
            if self.child.try_wait().unwrap().is_some() {
                return true;
            }
            thread::sleep(Duration::from_millis(10));
        }
        false
    }
}

impl Drop for Bridge {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[test]
fn a_report_travels_from_the_browser_to_the_engine() {
    let dir = Dir::new("report");
    let _engine = Engine::start(&dir);
    let mut app = Interface::new(&dir);
    let mut browser = Bridge::start(&dir);

    // Everything is off until the user allows it in the application.
    browser.expect_state("connected");
    assert_eq!(
        browser.next(),
        json!({ "event": "policy", "enabled": false, "vars": [], "sites": [], "sitesOff": [] })
    );

    app.allow("github.com", true);
    let policy = browser.next();
    assert_eq!(
        (&policy["enabled"], &policy["sites"]),
        (&json!(true), &json!(["github.com"]))
    );
    assert!(policy["vars"].as_array().unwrap().contains(&json!("page")));

    browser.send(&json!({ "active": true, "site": "github.com", "vars": { "website": "GitHub", "page": "Pull request #42" } }));
    app.wait_for_values(&json!({ "website": "GitHub", "page": "Pull request #42" }));
    assert_eq!(app.sources()[0]["name"], "Test Browser");

    // A page the user did not allow is dropped by the engine as well.
    browser.send(&json!({ "active": true, "site": "bank.example", "vars": { "page": "Balance" } }));
    app.wait_for_values(&json!({ "website": null, "page": null }));

    // A line break inside the JSON is still one report.
    let body = b"{\"active\":true,\n\"site\":\"github.com\",\r\n\"vars\":{\"page\":\"Two lines\"}}";
    let input = browser.input.as_mut().unwrap();
    input.write_all(&(body.len() as u32).to_ne_bytes()).unwrap();
    input.write_all(body).unwrap();
    app.wait_for_values(&json!({ "page": "Two lines" }));

    // The user switches the integration off again.
    app.allow("github.com", false);
    assert_eq!(browser.next()["enabled"], false);
    app.wait_for_values(&json!({ "page": null }));
}

#[test]
fn closing_the_browser_ends_the_bridge_and_withdraws_everything() {
    let dir = Dir::new("close");
    let _engine = Engine::start(&dir);
    let mut app = Interface::new(&dir);
    app.allow("github.com", true);
    let mut browser = Bridge::start(&dir);
    browser.expect_state("connected");
    browser.next();
    browser.send(&json!({ "active": true, "site": "github.com", "vars": { "page": "Here" } }));
    app.wait_for_values(&json!({ "page": "Here" }));

    drop(browser.input.take());
    assert!(browser.exits());
    app.wait_for_values(&json!({ "page": null }));
    assert_eq!(app.sources(), json!([]));
}

#[test]
fn waits_for_the_engine_and_survives_its_end() {
    let dir = Dir::new("wait");
    let browser = Bridge::start(&dir);
    browser.expect_state("offline");
    // The bridge must never start an engine.
    thread::sleep(Duration::from_millis(300));
    assert!(!endpoint_file(&dir.0).exists());

    // Started later, found at once.
    let engine = Engine::start(&dir);
    browser.expect_state("connected");
    assert_eq!(browser.next()["event"], "policy");

    // Killed: the endpoint file stays behind.
    drop(engine);
    browser.expect_state("offline");
    assert!(endpoint_file(&dir.0).exists());
    let start = Instant::now();
    let _engine = Engine::start(&dir);
    browser.expect_state("connected");
    assert!(
        start.elapsed() < Duration::from_secs(10),
        "it should not wait for the next retry"
    );
}

/// An engine that is ending still takes a connection for a moment, and then hangs up.
#[test]
fn an_engine_that_is_ending_does_not_count_as_one_that_refuses() {
    let dir = Dir::new("ending");
    let engine = Server::bind(&dir.0).unwrap();
    let browser = Bridge::start(&dir);
    let (mut reader, writer) = engine.accept().unwrap();
    assert!(reader.line().unwrap().is_some());
    drop(engine);
    drop((reader, writer));
    browser.expect_state("offline");
}

#[test]
fn an_engine_that_always_hangs_up_refuses() {
    let dir = Dir::new("refusing");
    let engine = Server::bind(&dir.0).unwrap();
    thread::spawn(move || {
        while let Ok((mut reader, _writer)) = engine.accept() {
            let _ = reader.line();
        }
    });
    Bridge::start(&dir).expect_state("refused");
}

#[test]
fn ends_with_the_browser_even_without_an_engine() {
    let dir = Dir::new("alone");
    let mut browser = Bridge::start(&dir);
    browser.expect_state("offline");
    drop(browser.input.take());
    assert!(browser.exits());
}

#[test]
fn strangers_and_oversized_messages_are_refused() {
    let dir = Dir::new("strangers");
    for args in [
        &["chrome-extension://pppppppppppppppppppppppppppppppp/"][..],
        &[],
    ] {
        let out = Command::new(bridge_program())
            .args(args)
            .env("PRESENCE_STUDIO_DIR", &dir.0)
            .stdin(Stdio::null())
            .output()
            .unwrap();
        assert!(!out.status.success() && out.stdout.is_empty());
    }
    let mut browser = Bridge::start(&dir);
    browser.expect_state("offline");
    browser
        .input
        .as_mut()
        .unwrap()
        .write_all(&u32::MAX.to_ne_bytes())
        .unwrap();
    assert!(browser.exits());
}
