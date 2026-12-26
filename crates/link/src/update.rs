//! What the programs share about installing an update.
//!
//! On Windows the running programs cannot be replaced, so a copy of the engine in the folder
//! `update` does it: the *updater*. While it works it holds a lock, and no other program starts.
//! The plan stays on disk until everything is done, so whoever starts next after a crash or a
//! power cut sees that something is left to do and hands over to the updater again.

use crate::{Hello, PROTOCOL, Role, connect};
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File, TryLockError},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    time::{Duration, Instant},
};

/// Argument that makes the copy of the engine install what is prepared.
pub const INSTALL: &str = "--install-update";
/// The engine starts for the first time after an update to this version.
pub const DONE: &str = "--updated-to";
/// The engine starts again because the update to this version did not work.
pub const FAILED: &str = "--update-failed";

const PLAN: &str = "plan.json";
const LOCK: &str = "lock";
const WINDOW: &str = "window";
/// After this many starts of the updater that led to nothing, the programs start as they are.
const STARTS: u32 = 12;

/// Another version may have written it, so what is missing gets its default.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Plan {
    pub from: String,
    pub to: String,
    /// Where the programs are installed.
    pub folder: PathBuf,
    /// How often the updater began.
    pub tries: u32,
    /// How often another program handed over to the updater.
    pub starts: u32,
    /// The copies of the old programs are complete. Until then nothing was replaced.
    pub saved: bool,
    /// The new version was started, so it may have changed the user's files.
    pub started: bool,
}

pub fn dir(data: &Path) -> PathBuf {
    data.join("update")
}
pub fn package(data: &Path) -> PathBuf {
    dir(data).join("setup.exe")
}
pub fn updater(data: &Path) -> PathBuf {
    dir(data).join(format!("presence-updater{}", std::env::consts::EXE_SUFFIX))
}

/// Write a file so that it is really on the disk, and complete or not there at all.
pub fn write_safely(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let new = path.with_extension("part");
    let mut f = File::create(&new)?;
    f.write_all(bytes)?;
    f.sync_all()?;
    drop(f);
    fs::rename(&new, path)?;
    // Elsewhere the new name is only on the disk when its folder is.
    #[cfg(unix)]
    if let Some(folder) = path.parent() {
        File::open(folder)?.sync_all()?;
    }
    Ok(())
}

impl Plan {
    pub fn read(data: &Path) -> Option<Self> {
        serde_json::from_slice(&fs::read(dir(data).join(PLAN)).ok()?).ok()
    }
    pub fn write(&self, data: &Path) -> io::Result<()> {
        write_safely(&dir(data).join(PLAN), &serde_json::to_vec(self)?)
    }
    pub fn is_given_up(&self) -> bool {
        self.starts > STARTS
    }
    /// Let the programs start although the update could not be brought to an end. The copies stay.
    pub fn give_up(&mut self, data: &Path) {
        self.starts = STARTS + 1;
        let _ = self.write(data);
    }
    /// From here on nothing is left to do.
    pub fn remove(data: &Path) {
        let _ = fs::remove_file(dir(data).join(PLAN));
    }
}

/// The lock of the updater, or `None` while another one works. It ends with the process.
pub fn lock(data: &Path) -> io::Result<Option<File>> {
    let file = File::options()
        .create(true)
        .truncate(false)
        .write(true)
        .open(dir(data).join(LOCK))?;
    match file.try_lock() {
        Ok(()) => Ok(Some(file)),
        Err(TryLockError::WouldBlock) => Ok(None),
        Err(TryLockError::Error(e)) => Err(e),
    }
}

/// The programs are being replaced right now.
pub fn is_running(data: &Path) -> bool {
    dir(data).join(LOCK).exists() && matches!(lock(data), Ok(None))
}

/// The programs are being replaced, or that was interrupted and has to go on.
pub fn is_pending(data: &Path) -> bool {
    is_running(data) || Plan::read(data).is_some_and(|p| !p.is_given_up())
}

/// Called first by every program that would otherwise start. `true` means that it has to end,
/// because the updater works, or works again after it was interrupted.
pub fn must_wait(data: &Path, window: bool) -> bool {
    match count_start(data) {
        Start::Free => return false,
        Start::Busy => {}
        Start::Continue(plan) => {
            if !start_updater(data, &plan) {
                forget_unsaved(data);
                return false;
            }
        }
    }
    if window {
        // The user wants to see the window, so the updater opens it at the end.
        let _ = fs::write(dir(data).join(WINDOW), "");
    }
    true
}

enum Start {
    /// Nothing is left to do, or it was given up.
    Free,
    Busy,
    Continue(Plan),
}

/// Under the lock, because two programs can start at the same time, and the updater writes the plan
/// as well. Counted here and not by the updater, because that may end before it can count.
fn count_start(data: &Path) -> Start {
    if !is_pending(data) {
        return Start::Free;
    }
    let held = match lock(data) {
        Ok(Some(held)) => held,
        Ok(None) => return Start::Busy,
        Err(_) => return Start::Free,
    };
    let Some(mut plan) = Plan::read(data) else {
        return Start::Free;
    };
    plan.starts += 1;
    let counted = plan.write(data).is_ok();
    drop(held);
    if counted && !plan.is_given_up() {
        Start::Continue(plan)
    } else {
        forget_unsaved(data);
        Start::Free
    }
}

/// Drop a plan of which nothing was done yet.
fn forget_unsaved(data: &Path) {
    if let Ok(Some(_held)) = lock(data)
        && Plan::read(data).is_some_and(|p| !p.saved)
    {
        Plan::remove(data);
    }
}

/// Start the updater and see it at work. If its file is gone or blocked, another copy is made.
fn start_updater(data: &Path, plan: &Plan) -> bool {
    let engine = format!("presence-engine{}", std::env::consts::EXE_SUFFIX);
    let spare = dir(data).join(format!(
        "presence-updater-2{}",
        std::env::consts::EXE_SUFFIX
    ));
    [None, Some(dir(data).join("old")), Some(plan.folder.clone())]
        .into_iter()
        .any(|source| {
            let program = match source {
                None => updater(data),
                Some(folder) => {
                    let copy = fs::read(folder.join(&engine))
                        .and_then(|bytes| write_safely(&spare, &bytes));
                    if copy.is_err() {
                        return false;
                    }
                    spare.clone()
                }
            };
            Command::new(program)
                .arg(INSTALL)
                .spawn()
                .is_ok_and(|mut c| is_at_work(data, &mut c))
        })
}

/// Something on the computer may end an unknown program right after its start.
fn is_at_work(data: &Path, child: &mut Child) -> bool {
    for _ in 0..60 {
        match child.try_wait() {
            // It has done everything, or another one works.
            Ok(Some(status)) => return status.success(),
            Ok(None) if is_running(data) => return true,
            Ok(None) => std::thread::sleep(Duration::from_millis(50)),
            Err(_) => return false,
        }
    }
    // Slow, but alive.
    true
}

pub fn window_wanted(data: &Path) -> bool {
    dir(data).join(WINDOW).exists()
}

/// Remove what the last update left behind. The updater cannot delete itself.
pub fn clean(data: &Path) {
    if dir(data).exists() && !is_running(data) && Plan::read(data).is_none() {
        let _ = fs::remove_dir_all(dir(data));
    }
}

/// Wait for a program, and end it if it takes too long. `None` if it had to be ended.
pub fn wait(child: &mut Child, patience: Duration) -> io::Result<Option<i32>> {
    let end = Instant::now() + patience;
    loop {
        if let Some(status) = child.try_wait()? {
            return Ok(Some(status.code().unwrap_or(-1)));
        }
        if Instant::now() > end {
            let _ = child.kill();
            let _ = child.wait();
            return Ok(None);
        }
        std::thread::sleep(Duration::from_millis(30));
    }
}

/// What a program says about its own version. `None` if it does not even run.
pub fn version_of(program: &mut Command) -> Option<String> {
    let mut child = program
        .arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut out = child.stdout.take()?;
    if wait(&mut child, Duration::from_secs(20)).ok()? != Some(0) {
        return None;
    }
    let mut text = String::new();
    out.read_to_string(&mut text).ok()?;
    Some(text.trim().to_owned())
}

/// Whether an engine of this version answers within a while.
pub fn is_healthy(data: &Path, version: &str, patience: Duration) -> bool {
    let end = Instant::now() + patience;
    while Instant::now() < end {
        if running_version(data).as_deref() == Some(version) {
            return true;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    false
}

fn running_version(data: &Path) -> Option<String> {
    let hello = Hello {
        protocol: PROTOCOL,
        role: Role::Helper,
        name: "Updater".into(),
    };
    let data = data.to_owned();
    let (send, answer) = std::sync::mpsc::channel();
    // In a thread, because an engine that hangs may keep each step from ever coming back.
    std::thread::spawn(move || {
        let Ok((mut reader, mut writer)) = connect(&data, &hello) else {
            return;
        };
        let _ = writer.send(&serde_json::json!({ "id": 1, "method": "load" }));
        while let Ok(Some(v)) = reader.receive::<serde_json::Value>() {
            if v["id"] == 1 {
                let version = v["ok"]["state"]["version"].as_str().map(str::to_owned);
                let _ = send.send(version);
                break;
            }
        }
    });
    answer.recv_timeout(Duration::from_secs(3)).ok().flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn data(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("ps-update-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(dir(&d)).unwrap();
        d
    }

    fn plan() -> Plan {
        Plan {
            from: "1.0.0".into(),
            to: "1.1.0".into(),
            folder: "x".into(),
            ..Plan::default()
        }
    }

    #[test]
    fn programs_wait_only_while_the_updater_works() {
        let d = data("lock");
        assert!(!must_wait(&d, true) && !window_wanted(&d));
        let held = lock(&d).unwrap().unwrap();
        assert!(is_running(&d) && lock(&d).unwrap().is_none());
        assert!(must_wait(&d, false) && !window_wanted(&d));
        assert!(must_wait(&d, true) && window_wanted(&d));
        clean(&d);
        assert!(dir(&d).exists(), "still in use");
        drop(held);
        assert!(!must_wait(&d, false));
        clean(&d);
        assert!(!dir(&d).exists());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn a_plan_without_an_updater_never_keeps_the_app_from_starting() {
        let d = data("lost");
        plan().write(&d).unwrap();
        assert_eq!(Plan::read(&d), Some(plan()));
        clean(&d);
        assert!(dir(&d).exists(), "something is left to do");
        assert!(!must_wait(&d, false));
        assert_eq!(Plan::read(&d), None);
        fs::remove_dir_all(d).unwrap();
    }

    /// The programs may be mixed then, so the copies have to stay for the next update.
    #[test]
    fn an_updater_that_never_works_does_not_lock_the_app_for_good() {
        let d = data("stuck");
        let mut stuck = Plan {
            saved: true,
            ..plan()
        };
        stuck.write(&d).unwrap();
        assert!(is_pending(&d));
        assert!(!must_wait(&d, false), "there is no updater");
        assert_eq!(Plan::read(&d).unwrap().starts, 1);
        assert!(is_pending(&d));
        stuck.give_up(&d);
        assert!(!is_pending(&d) && !must_wait(&d, false));
        clean(&d);
        assert!(Plan::read(&d).is_some());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn programs_that_start_together_agree() {
        let d = data("together");
        let saved = Plan {
            saved: true,
            ..plan()
        };
        saved.write(&d).unwrap();
        std::thread::scope(|s| {
            for _ in 0..8 {
                s.spawn(|| count_start(&d));
            }
        });
        let now = Plan::read(&d).unwrap();
        assert!(now.saved && (1..=8).contains(&now.starts));
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn a_plan_of_another_version_is_understood() {
        let d = data("other");
        fs::write(dir(&d).join(PLAN), r#"{"to":"9","saved":true,"new":1}"#).unwrap();
        let p = Plan::read(&d).unwrap();
        assert!(p.saved && p.to == "9" && p.tries == 0);
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn a_half_written_plan_counts_as_none() {
        let d = data("torn");
        fs::write(dir(&d).join(PLAN), b"{\"from\":\"1").unwrap();
        assert_eq!(Plan::read(&d), None);
        assert!(!must_wait(&d, false));
        fs::remove_dir_all(d).unwrap();
    }
}
