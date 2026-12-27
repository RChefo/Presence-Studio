//! Files on disk. Every write replaces the file in one step and keeps the previous version, so a
//! crash or a full disk never loses the library.

use presence_core::{Library, Settings, arbiter::Session, library::LIBRARY_VERSION};
use serde::{Deserialize, Serialize, de::DeserializeOwned, de::IgnoredAny};
use std::{
    cell::RefCell,
    fs::{self, File, TryLockError},
    io::{self, ErrorKind, Write},
    path::{Path, PathBuf},
    thread,
    time::Duration,
};

const LIBRARY: &str = "library.json";
const SETTINGS: &str = "settings.json";
const SESSION: &str = "session.json";

/// Scanners and backup programs hold a file for a moment.
const PATIENCE: (u32, Duration) = if cfg!(test) {
    (2, Duration::from_millis(5))
} else {
    (10, Duration::from_millis(100))
};

pub struct Store {
    dir: PathBuf,
    /// Files that exist but could not be read. Writing them would destroy what they hold.
    frozen: RefCell<Vec<&'static str>>,
    _lock: File,
}

/// How a file was read. Anything but `Good` is shown to the user once.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Loaded {
    Good,
    /// The file was damaged and the previous version was used.
    Previous,
    /// Some entries were not understood and left out. A copy of the file was kept.
    Repaired,
    /// Written by a newer version of this program. A copy of the file was kept.
    Newer,
    /// Both versions were damaged. The file was set aside and defaults were used.
    Reset,
    /// The file is there and cannot be read. Defaults are used and nothing is written over it.
    Unreadable,
}

/// Just enough of a library to see whether anything was left out.
#[derive(Default, Deserialize)]
#[serde(default)]
struct Outline {
    version: u32,
    profiles: Vec<IgnoredAny>,
    rules: Vec<IgnoredAny>,
    apps: Vec<IgnoredAny>,
    drafts: std::collections::BTreeMap<String, IgnoredAny>,
}

/// The content of a file, or `None` if there is no such file.
fn read(path: &Path) -> io::Result<Option<Vec<u8>>> {
    let (tries, pause) = PATIENCE;
    for left in (0..tries).rev() {
        match fs::read(path) {
            Ok(bytes) => return Ok(Some(bytes)),
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
            Err(e) if left == 0 => return Err(e),
            Err(_) => thread::sleep(pause),
        }
    }
    unreachable!("the last try returns")
}

/// Windows refuses to replace a file that is marked read-only.
fn unprotect(path: &Path) {
    #[cfg(windows)]
    if let Ok(meta) = fs::metadata(path)
        && meta.permissions().readonly()
    {
        let mut p = meta.permissions();
        #[expect(clippy::permissions_set_readonly_false, reason = "Windows only")]
        p.set_readonly(false);
        let _ = fs::set_permissions(path, p);
    }
    #[cfg(not(windows))]
    let _ = path;
}

fn write(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut f = File::create(path)?;
    f.write_all(bytes)?;
    f.sync_all()
}

impl Store {
    /// Open the data directory. `None` means another engine is using it.
    pub fn open(dir: &Path) -> io::Result<Option<Self>> {
        fs::create_dir_all(dir)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(dir, fs::Permissions::from_mode(0o700))?;
        }
        let lock = File::options()
            .create(true)
            .truncate(false)
            .write(true)
            .open(dir.join("engine.lock"))?;
        match lock.try_lock() {
            Ok(()) => Ok(Some(Self {
                dir: dir.to_owned(),
                frozen: RefCell::default(),
                _lock: lock,
            })),
            Err(TryLockError::WouldBlock) => Ok(None),
            Err(TryLockError::Error(e)) => Err(e),
        }
    }

    pub fn library(&self) -> (Library, Loaded) {
        let (mut l, mut how, bytes): (Library, _, _) = self.load(LIBRARY);
        let outline: Outline = serde_json::from_slice(&bytes).unwrap_or_default();
        let found = (
            l.profiles.len(),
            l.rules.len(),
            l.apps.len(),
            l.drafts.len(),
        );
        let there = (
            outline.profiles.len(),
            outline.rules.len(),
            outline.apps.len(),
            outline.drafts.len(),
        );
        let copy = if outline.version > LIBRARY_VERSION {
            Some((Loaded::Newer, format!("library.v{}.json", outline.version)))
        } else if found != there {
            Some((Loaded::Repaired, "library.damaged".to_owned()))
        } else {
            None
        };
        if let Some((kind, name)) = copy {
            if write(&self.dir.join(name), &bytes).is_err() {
                // Without a copy, the next change would lose those entries for good.
                self.freeze(LIBRARY);
            }
            if how == Loaded::Good {
                how = kind;
            }
        }
        l.sanitise();
        (l, how)
    }

    pub fn settings(&self) -> (Settings, Loaded) {
        let (mut s, how, _): (Settings, _, _) = self.load(SETTINGS);
        s.sanitise();
        (s, how)
    }

    /// The last state, or `None` if there was one and it is lost. There is no previous version to
    /// fall back to, because that could be the state before the user went private.
    pub fn session(&self) -> Option<Session> {
        // A state that was written and did not get its place yet is the latest one.
        let new = self.dir.join(SESSION).with_extension("new");
        if new.exists() {
            let bytes = read(&new).ok().flatten()?;
            return serde_json::from_slice(&bytes).ok();
        }
        match read(&self.dir.join(SESSION)) {
            Ok(Some(bytes)) => serde_json::from_slice(&bytes).ok(),
            Ok(None) => {
                let used = [LIBRARY, SETTINGS].iter().any(|n| {
                    let path = self.dir.join(n);
                    path.exists() || path.with_extension("bak").exists()
                });
                (!used).then(Session::default)
            }
            Err(_) => None,
        }
    }

    pub fn save_library(&self, v: &Library) -> io::Result<()> {
        self.save(LIBRARY, v)
    }

    pub fn save_settings(&self, v: &Settings) -> io::Result<()> {
        self.save(SETTINGS, v)
    }

    pub fn save_session(&self, v: &Session) -> io::Result<()> {
        let saved = self.save(SESSION, v);
        if saved.is_err() {
            // What is still there is out of date and could reveal what was hidden since. Without
            // it, the next start is private.
            let _ = fs::remove_file(self.dir.join(SESSION));
        }
        saved
    }

    fn freeze(&self, name: &'static str) {
        self.frozen.borrow_mut().push(name);
    }

    fn load<T: DeserializeOwned + Default>(&self, name: &'static str) -> (T, Loaded, Vec<u8>) {
        let nothing = |how| (T::default(), how, Vec::new());
        let path = self.dir.join(name);
        let damaged = match read(&path) {
            Ok(Some(bytes)) => match serde_json::from_slice(&bytes) {
                Ok(v) => return (v, Loaded::Good, bytes),
                Err(_) => {
                    // Keep the damaged file: it may be repairable by hand.
                    let _ = fs::rename(&path, path.with_extension("damaged"));
                    true
                }
            },
            Ok(None) => false,
            Err(_) => {
                self.freeze(name);
                return nothing(Loaded::Unreadable);
            }
        };
        match read(&path.with_extension("bak")) {
            Ok(Some(bytes)) => match serde_json::from_slice(&bytes) {
                Ok(v) => {
                    // Put it in place, so that this is not found again at every start.
                    let _ = self.replace(&path, &bytes);
                    (v, Loaded::Previous, bytes)
                }
                Err(_) => nothing(Loaded::Reset),
            },
            Ok(None) if damaged => nothing(Loaded::Reset),
            Ok(None) => nothing(Loaded::Good),
            Err(_) => {
                self.freeze(name);
                nothing(Loaded::Unreadable)
            }
        }
    }

    fn replace(&self, path: &Path, bytes: &[u8]) -> io::Result<()> {
        let new = path.with_extension("new");
        write(&new, bytes)?;
        unprotect(path);
        fs::rename(&new, path)?;
        // The new name itself has to reach the disk as well.
        #[cfg(unix)]
        File::open(&self.dir)?.sync_all()?;
        Ok(())
    }

    fn save(&self, name: &'static str, value: &impl Serialize) -> io::Result<()> {
        if self.frozen.borrow().contains(&name) {
            return Err(io::Error::other("the file could not be read"));
        }
        let path = self.dir.join(name);
        let bytes = serde_json::to_vec(value)?;
        if name != SESSION && path.exists() {
            // The file never leaves its place, so there is no moment without one.
            let previous = path.with_extension("bak");
            unprotect(&previous);
            let _ = fs::remove_file(&previous);
            if fs::hard_link(&path, &previous).is_err() {
                fs::copy(&path, &previous)?;
            }
        }
        self.replace(&path, &bytes)
    }

    /// Delete everything the user made, including copies set aside. The lock and the endpoint stay,
    /// because they belong to the running engine.
    pub fn erase(&self) -> io::Result<()> {
        for entry in fs::read_dir(&self.dir)? {
            let entry = entry?;
            let name = entry.file_name();
            let name = name.to_string_lossy();
            // The window keeps its copies of uploaded pictures here.
            if name == "pictures" {
                fs::remove_dir_all(entry.path())?;
            } else if ["library.", "settings.", "session.", "pictures."]
                .iter()
                .any(|n| name.starts_with(n))
            {
                unprotect(&entry.path());
                fs::remove_file(entry.path())?;
            }
        }
        self.frozen.borrow_mut().clear();
        presence_link::forget_window(&self.dir);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use presence_core::Profile;

    fn dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("ps-store-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        d
    }

    fn library(name: &str) -> Library {
        Library {
            version: 1,
            profiles: vec![Profile {
                id: name.into(),
                ..Default::default()
            }],
            ..Default::default()
        }
    }

    #[test]
    fn only_one_engine_per_directory() {
        let d = dir("lock");
        let first = Store::open(&d).unwrap();
        assert!(first.is_some() && Store::open(&d).unwrap().is_none());
        drop(first);
        assert!(Store::open(&d).unwrap().is_some());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn a_damaged_file_falls_back_to_the_previous_version() {
        let d = dir("damaged");
        let s = Store::open(&d).unwrap().unwrap();
        assert_eq!(
            s.library(),
            (
                Library {
                    version: 1,
                    ..Default::default()
                },
                Loaded::Good
            )
        );
        s.save_library(&library("one")).unwrap();
        s.save_library(&library("two")).unwrap();
        assert_eq!(s.library(), (library("two"), Loaded::Good));

        fs::write(d.join("library.json"), b"{\"profiles\": [{\"id\"").unwrap();
        assert_eq!(s.library(), (library("one"), Loaded::Previous));
        assert!(d.join("library.damaged").exists());

        assert_eq!(s.library(), (library("one"), Loaded::Good), "told once");

        fs::write(d.join("library.json"), b"\0\0\0").unwrap();
        fs::write(d.join("library.bak"), b"").unwrap();
        assert_eq!(s.library().1, Loaded::Reset);
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn a_missing_file_falls_back_to_the_previous_version() {
        let d = dir("crash");
        let s = Store::open(&d).unwrap().unwrap();
        s.save_library(&library("one")).unwrap();
        fs::rename(d.join("library.json"), d.join("library.bak")).unwrap();
        assert_eq!(s.library(), (library("one"), Loaded::Previous));
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn a_file_that_cannot_be_read_is_never_overwritten() {
        let d = dir("unreadable");
        let s = Store::open(&d).unwrap().unwrap();
        // A folder in its place fails to read on every system, like a locked file.
        fs::create_dir(d.join("library.json")).unwrap();
        assert_eq!(s.library().1, Loaded::Unreadable);
        fs::remove_dir(d.join("library.json")).unwrap();
        assert!(s.save_library(&library("empty")).is_err());
        s.save_settings(&Settings::default()).unwrap();
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn what_is_not_understood_is_kept_in_a_copy() {
        let d = dir("newer");
        let s = Store::open(&d).unwrap().unwrap();
        let odd = br#"{"version":1,"profiles":[{"id":"a"},{"id":7}]}"#;
        fs::write(d.join("library.json"), odd).unwrap();
        let (l, how) = s.library();
        assert_eq!((l.profiles.len(), how), (1, Loaded::Repaired));
        assert_eq!(fs::read(d.join("library.damaged")).unwrap(), odd);

        let newer = br#"{"version":9,"profiles":[{"id":"a"}],"later":true}"#;
        fs::write(d.join("library.json"), newer).unwrap();
        assert_eq!(s.library().1, Loaded::Newer);
        assert_eq!(fs::read(d.join("library.v9.json")).unwrap(), newer);
        s.erase().unwrap();
        assert!(!d.join("library.v9.json").exists());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn a_lost_session_is_noticed() {
        let d = dir("session");
        let s = Store::open(&d).unwrap().unwrap();
        assert_eq!(s.session(), Some(Session::default()), "first start");
        s.save_library(&library("one")).unwrap();
        assert_eq!(s.session(), None, "missing");
        let private = Session {
            private: true,
            ..Default::default()
        };
        s.save_session(&Session::default()).unwrap();
        s.save_session(&private).unwrap();
        assert_eq!(s.session(), Some(private));
        fs::write(d.join("session.json"), b"\0\0").unwrap();
        assert_eq!(s.session(), None, "torn");
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn a_read_only_file_can_be_changed_more_than_once() {
        let d = dir("readonly");
        let s = Store::open(&d).unwrap().unwrap();
        s.save_settings(&Settings::default()).unwrap();
        let file = d.join("settings.json");
        let mut p = fs::metadata(&file).unwrap().permissions();
        p.set_readonly(true);
        fs::set_permissions(&file, p).unwrap();
        for _ in 0..3 {
            s.save_settings(&Settings::default()).unwrap();
        }
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn erasing_leaves_no_user_data() {
        let d = dir("erase");
        let s = Store::open(&d).unwrap().unwrap();
        s.save_library(&library("one")).unwrap();
        s.save_library(&library("two")).unwrap();
        s.save_settings(&Settings::default()).unwrap();
        fs::create_dir(d.join("pictures")).unwrap();
        for name in ["pictures/a", "pictures.json", "pictures.damaged.json"] {
            fs::write(d.join(name), "").unwrap();
        }
        s.erase().unwrap();
        let left: Vec<_> = fs::read_dir(&d)
            .unwrap()
            .map(|e| e.unwrap().file_name())
            .collect();
        assert_eq!(left, ["engine.lock"]);
        drop(s);
        fs::remove_dir_all(d).unwrap();
    }
}
