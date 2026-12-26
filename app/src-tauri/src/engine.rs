//! Finding, starting and talking to the engine.

use presence_link::{Hello, PROTOCOL, Reader, Role, Writer, connect, connect_within, data_dir};
use serde_json::{Value, json};
use std::{
    io,
    path::PathBuf,
    process::{Child, Command},
    time::Duration,
};

pub type Link = (Reader, Writer);

/// Requests made here use identifiers the page never uses. It counts up from 1.
const OWN_ID: u64 = u64::MAX;

fn hello(role: Role) -> Hello {
    Hello {
        protocol: PROTOCOL,
        role,
        name: "Presence Studio".into(),
    }
}

fn program() -> io::Result<PathBuf> {
    let name = if cfg!(windows) {
        "presence-engine.exe"
    } else {
        "presence-engine"
    };
    Ok(std::env::current_exe()?.with_file_name(name))
}

/// An AppImage is one file that holds both programs. The engine has to be started through that
/// file again, because the folder it runs from disappears when this process ends.
fn command() -> io::Result<Command> {
    Ok(match std::env::var_os("APPIMAGE") {
        Some(image) => {
            let mut c = Command::new(image);
            c.arg(ENGINE_FLAG);
            c
        }
        None => Command::new(program()?),
    })
}

pub const ENGINE_FLAG: &str = "--engine";

/// Become the engine. Called before any window code runs.
#[cfg(unix)]
pub fn become_engine(args: &[String]) -> io::Error {
    use std::os::unix::process::CommandExt;
    match program() {
        Ok(path) => Command::new(path).args(args).exec(),
        Err(e) => e,
    }
}

fn start(more: &[&str]) -> io::Result<Child> {
    let mut c = command()?;
    c.arg("--background").args(more);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // Its own group, so that it outlives this process and any console.
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x200;
        c.creation_flags(CREATE_NEW_PROCESS_GROUP);
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        c.process_group(0);
    }
    c.spawn()
}

fn link() -> io::Result<Link> {
    let (dir, hello) = (data_dir(), hello(Role::Interface));
    connect(&dir, &hello).or_else(|_| {
        start(&[])?;
        connect_within(&dir, &hello, Duration::from_secs(8))
    })
}

/// Ask and wait for the answer. Events that arrive first are skipped, so use this only before
/// the page listens.
fn ask(link: &mut Link, method: &str, params: Value) -> io::Result<Value> {
    link.1
        .send(&json!({ "id": OWN_ID, "method": method, "params": params }))?;
    while let Some(v) = link.0.receive::<Value>()? {
        if v["id"] == OWN_ID {
            return Ok(v["ok"].clone());
        }
    }
    Err(io::ErrorKind::ConnectionReset.into())
}

pub enum Opened {
    /// Another window is open and was brought to the front.
    Other,
    Ready(Link),
}

/// Connect, start the engine if needed, and replace one that an update left behind.
pub fn open(page: Option<&str>) -> io::Result<Opened> {
    let mut l = link()?;
    presence_link::hand_over_focus();
    let mut answer = ask(&mut l, "focus", json!({ "page": page }))?;
    if answer["other"] != true && answer["version"] != env!("CARGO_PKG_VERSION") {
        let _ = ask(&mut l, "quit", Value::Null);
        while l.0.line().is_ok_and(|v| v.is_some()) {}
        drop(l);
        // Returns once the old process is gone and its lock is free.
        command()?.arg("--quit").status()?;
        std::thread::sleep(Duration::from_millis(100));
        l = link()?;
        answer = ask(&mut l, "focus", json!({ "page": page }))?;
    }
    Ok(if answer["other"] == true {
        Opened::Other
    } else {
        Opened::Ready(l)
    })
}

/// Tell a running engine something, without starting one.
pub fn tell(method: &str, params: Value) -> io::Result<Value> {
    let mut link = connect(&data_dir(), &hello(Role::Helper))?;
    ask(&mut link, method, params)
}

/// Replace the running engine by the one that an update has just put in its place.
#[cfg(not(windows))]
pub fn change_to(version: &str) -> Result<(), String> {
    use presence_link::update::{DONE, version_of};
    let mut me = Command::new(
        tauri::process::current_binary(&tauri::Env::default()).map_err(|e| e.to_string())?,
    );
    if version_of(&mut me).as_deref() != Some(version) {
        return Err("the new version does not start".into());
    }
    restart(DONE, version, version)
}

/// Start the engine of the old version again after an update that did not work.
#[cfg(not(windows))]
pub fn go_back(failed: &str) -> Result<(), String> {
    restart(
        presence_link::update::FAILED,
        failed,
        env!("CARGO_PKG_VERSION"),
    )
}

#[cfg(not(windows))]
fn restart(what: &str, update: &str, expected: &str) -> Result<(), String> {
    // Returns once the old process is gone and its lock is free.
    let _ = command().and_then(|mut c| c.arg("--quit").status());
    let mut engine = start(&[what, update]).map_err(|e| e.to_string())?;
    let patience = Duration::from_secs(30);
    if presence_link::update::is_healthy(&data_dir(), expected, patience) {
        Ok(())
    } else {
        // It holds the lock of the data folder, so no other engine could start. The whole group,
        // because an AppImage can be two processes.
        // SAFETY: a plain call. The process is our child and was not waited for, so its number is
        // still its own.
        unsafe { libc::kill(-(engine.id().cast_signed()), libc::SIGKILL) };
        let _ = engine.wait();
        Err("the engine does not answer".into())
    }
}
