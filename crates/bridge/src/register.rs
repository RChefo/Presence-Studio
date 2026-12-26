//! Tells browsers where this program is. Everything is per user and needs no administrator.

use crate::ids;
use presence_link::product::{NAME, NATIVE_HOST};
use serde_json::json;
use std::{
    fs, io,
    path::{Path, PathBuf},
};

struct Browser {
    id: &'static str,
    name: &'static str,
    firefox: bool,
    /// Below `HKCU\Software`. Vivaldi, Opera and Brave read Chrome's key.
    windows: &'static str,
    /// Below `~/Library/Application Support`.
    macos: &'static [&'static str],
    /// Below `~/.config`.
    linux: &'static [&'static str],
    /// Sandboxed Linux packages, which cannot start programs of the system.
    sandboxed: &'static [&'static str],
}

/// Brave reads Chrome's folders; its own are written as well in case that changes. The last
/// folder is always the browser's own.
const BROWSERS: [Browser; 7] = [
    Browser {
        id: "chrome",
        name: "Google Chrome",
        firefox: false,
        windows: "Google\\Chrome",
        macos: &["Google/Chrome"],
        linux: &["google-chrome"],
        sandboxed: &[".var/app/com.google.Chrome"],
    },
    Browser {
        id: "chromium",
        name: "Chromium",
        firefox: false,
        windows: "Chromium",
        macos: &["Chromium"],
        linux: &["chromium"],
        sandboxed: &[".var/app/org.chromium.Chromium", "snap/chromium"],
    },
    Browser {
        id: "edge",
        name: "Microsoft Edge",
        firefox: false,
        windows: "Microsoft\\Edge",
        macos: &["Microsoft Edge"],
        linux: &["microsoft-edge"],
        sandboxed: &[".var/app/com.microsoft.Edge"],
    },
    Browser {
        id: "brave",
        name: "Brave",
        firefox: false,
        windows: "Google\\Chrome",
        macos: &["Google/Chrome", "BraveSoftware/Brave-Browser"],
        linux: &["google-chrome", "BraveSoftware/Brave-Browser"],
        sandboxed: &[".var/app/com.brave.Browser", "snap/brave"],
    },
    Browser {
        id: "vivaldi",
        name: "Vivaldi",
        firefox: false,
        windows: "Google\\Chrome",
        macos: &["Vivaldi"],
        linux: &["vivaldi"],
        sandboxed: &[".var/app/com.vivaldi.Vivaldi"],
    },
    Browser {
        id: "opera",
        name: "Opera",
        firefox: false,
        windows: "Google\\Chrome",
        macos: &["com.operasoftware.Opera"],
        linux: &["opera"],
        sandboxed: &[".var/app/com.opera.Opera", "snap/opera"],
    },
    Browser {
        id: "firefox",
        name: "Firefox",
        firefox: true,
        windows: "Mozilla",
        macos: &["Mozilla"],
        // See `firefox_folder`.
        linux: &[],
        // The snap starts hosts through a portal.
        sandboxed: &[".var/app/org.mozilla.firefox"],
    },
];

pub fn command(args: &[String]) -> Result<(), String> {
    let mut args = args.iter().map(String::as_str);
    let register = args.next() == Some("--register");
    let (mut root, mut program, mut chosen) = (None, None, Vec::new());
    while let Some(arg) = args.next() {
        match arg {
            "--root" => root = Some(args.next().ok_or("--root needs a value")?.to_owned()),
            "--path" => program = Some(PathBuf::from(args.next().ok_or("--path needs a value")?)),
            id if register => chosen.push(
                BROWSERS
                    .iter()
                    .find(|b| b.id == id)
                    .ok_or(format!("unknown browser: {id}"))?,
            ),
            other => return Err(format!("unknown option: {other}")),
        }
    }
    let system = System::new(root).map_err(|e| e.to_string())?;
    if !register {
        return system.unregister().map_err(|e| e.to_string());
    }
    let program = match program {
        Some(p) => std::path::absolute(p).map_err(|e| e.to_string())?,
        None => std::env::current_exe().map_err(|e| e.to_string())?,
    };
    if !program.is_file() {
        return Err(format!("not a file: {}", program.display()));
    }
    let mut failed = false;
    for b in BROWSERS.iter().filter(|b| {
        if chosen.is_empty() {
            system.has(b)
        } else {
            chosen.iter().any(|c| c.id == b.id)
        }
    }) {
        match system.register(b, &program) {
            Ok(()) => println!("{}: registered", b.name),
            Err(e) => {
                failed = true;
                println!("{}: {e}", b.name);
            }
        }
    }
    for b in BROWSERS.iter().filter(|b| system.has_sandboxed(b)) {
        println!(
            "{}: a sandboxed package (Flatpak or Snap) was found, which cannot use this",
            b.name
        );
    }
    if failed {
        Err("some browsers could not be registered".into())
    } else {
        Ok(())
    }
}

fn manifest(firefox: bool, program: &Path) -> Vec<u8> {
    let mut m = json!({
        "name": NATIVE_HOST,
        "description": format!("Connects the browser extension to {NAME}"),
        "path": program.to_string_lossy(),
        "type": "stdio",
    });
    if firefox {
        m["allowed_extensions"] = json!([ids::FIREFOX]);
    } else {
        m["allowed_origins"] = json!(ids::origins());
    }
    let mut text = serde_json::to_vec_pretty(&m).expect("plain data");
    text.push(b'\n');
    text
}

/// This runs at every start of the engine, so an unchanged file is left alone.
fn write_if_changed(file: &Path, content: &[u8]) -> io::Result<()> {
    if fs::read(file).is_ok_and(|old| old == content) {
        return Ok(());
    }
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir)?;
    }
    fs::write(file, content)
}

fn remove(file: &Path) -> io::Result<()> {
    match fs::remove_file(file) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

#[cfg(not(windows))]
use on_unix::System;
#[cfg(windows)]
use on_windows::System;

#[cfg(windows)]
mod on_windows {
    use super::*;
    use windows_registry::CURRENT_USER;

    pub struct System {
        /// Key below `HKEY_CURRENT_USER`.
        key: String,
        /// The registry points to manifests in our own folder.
        files: PathBuf,
    }

    impl System {
        pub fn new(root: Option<String>) -> io::Result<Self> {
            Ok(Self {
                key: root.unwrap_or_else(|| "Software".into()),
                files: presence_link::data_dir().join("native-messaging"),
            })
        }

        /// Keys are cheap and are read only by an installed browser.
        pub fn has(&self, _: &Browser) -> bool {
            true
        }

        pub fn has_sandboxed(&self, b: &Browser) -> bool {
            let _ = b.sandboxed;
            false
        }

        fn hosts(&self, b: &Browser) -> String {
            format!("{}\\{}\\NativeMessagingHosts", self.key, b.windows)
        }

        pub fn register(&self, b: &Browser, program: &Path) -> io::Result<()> {
            let _ = (b.macos, b.linux);
            let file = self.files.join(if b.firefox {
                "firefox.json"
            } else {
                "chromium.json"
            });
            write_if_changed(&file, &manifest(b.firefox, program))?;
            let key = CURRENT_USER.create(format!("{}\\{NATIVE_HOST}", self.hosts(b)))?;
            key.set_string("", file.to_string_lossy())?;
            Ok(())
        }

        pub fn unregister(&self) -> io::Result<()> {
            for b in &BROWSERS {
                // Only our own key. The folder above belongs to all native hosts.
                let hosts = self.hosts(b);
                if CURRENT_USER.open(format!("{hosts}\\{NATIVE_HOST}")).is_ok() {
                    CURRENT_USER.remove_tree(format!("{hosts}\\{NATIVE_HOST}"))?;
                }
            }
            remove(&self.files.join("chromium.json"))?;
            remove(&self.files.join("firefox.json"))?;
            let _ = fs::remove_dir(&self.files);
            Ok(())
        }
    }
}

#[cfg(not(windows))]
mod on_unix {
    use super::*;

    pub struct System {
        home: PathBuf,
        config: PathBuf,
    }

    impl System {
        pub fn new(root: Option<String>) -> io::Result<Self> {
            let set = |k: &str| {
                std::env::var_os(k)
                    .map(PathBuf::from)
                    .filter(|p| p.is_absolute())
            };
            let missing = || io::Error::new(io::ErrorKind::NotFound, "HOME is not set");
            let injected = root.map(PathBuf::from);
            let home = injected
                .clone()
                .or_else(|| set("HOME"))
                .ok_or_else(missing)?;
            let config = if cfg!(target_os = "macos") {
                home.join("Library/Application Support")
            } else {
                // A test root replaces everything.
                set("XDG_CONFIG_HOME")
                    .filter(|_| injected.is_none())
                    .unwrap_or_else(|| home.join(".config"))
            };
            Ok(Self { home, config })
        }

        fn folders(&self, b: &Browser) -> Vec<PathBuf> {
            let _ = b.windows;
            if cfg!(target_os = "macos") {
                return b
                    .macos
                    .iter()
                    .map(|f| self.config.join(f).join("NativeMessagingHosts"))
                    .collect();
            }
            if b.firefox {
                return self.firefox_folders();
            }
            b.linux
                .iter()
                .map(|f| self.config.join(f).join("NativeMessagingHosts"))
                .collect()
        }

        /// Never create `~/.mozilla`: when it exists, Firefox 147 and later take it for an old
        /// profile folder and stop using the profile in `~/.config/mozilla`. Firefox reads
        /// hosts from the new place since version 164.
        fn firefox_folders(&self) -> Vec<PathBuf> {
            let (old, new) = (self.home.join(".mozilla"), self.config.join("mozilla"));
            let mut out = Vec::new();
            if new.exists() || !old.exists() {
                out.push(new.join("native-messaging-hosts"));
            }
            if old.exists() {
                out.push(old.join("native-messaging-hosts"));
            }
            out
        }

        /// Whether this user has started the browser before.
        pub fn has(&self, b: &Browser) -> bool {
            self.folders(b)
                .last()
                .and_then(|f| f.parent())
                .is_some_and(Path::exists)
        }

        pub fn has_sandboxed(&self, b: &Browser) -> bool {
            cfg!(target_os = "linux") && b.sandboxed.iter().any(|s| self.home.join(s).exists())
        }

        pub fn register(&self, b: &Browser, program: &Path) -> io::Result<()> {
            for folder in self.folders(b) {
                write_if_changed(
                    &folder.join(format!("{NATIVE_HOST}.json")),
                    &manifest(b.firefox, program),
                )?;
            }
            Ok(())
        }

        pub fn unregister(&self) -> io::Result<()> {
            for b in &BROWSERS {
                for folder in self.folders(b) {
                    remove(&folder.join(format!("{NATIVE_HOST}.json")))?;
                }
            }
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_family_gets_its_own_kind_of_manifest() {
        let read = |firefox| -> serde_json::Value {
            serde_json::from_slice(&manifest(
                firefox,
                Path::new("/opt/presence \"studio\"/bridge"),
            ))
            .unwrap()
        };
        let (chromium, firefox) = (read(false), read(true));
        assert_eq!(chromium["name"], NATIVE_HOST);
        assert_eq!(chromium["path"], "/opt/presence \"studio\"/bridge");
        assert!(chromium["allowed_extensions"].is_null() && firefox["allowed_origins"].is_null());
        assert_eq!(firefox["allowed_extensions"], json!([ids::FIREFOX]));
        // Chromium accepts neither wildcards nor an origin without the final slash.
        for origin in chromium["allowed_origins"].as_array().unwrap() {
            let origin = origin.as_str().unwrap();
            assert!(
                origin.starts_with("chrome-extension://")
                    && origin.ends_with('/')
                    && !origin.contains('*')
            );
        }
    }

    #[test]
    fn the_host_name_is_one_browsers_accept() {
        assert!(
            NATIVE_HOST
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'.')
        );
        assert!(
            !NATIVE_HOST.starts_with('.')
                && !NATIVE_HOST.ends_with('.')
                && !NATIVE_HOST.contains("..")
        );
    }

    #[test]
    fn mistakes_on_the_command_line_change_nothing() {
        let run =
            |list: &[&str]| command(&list.iter().map(|s| (*s).to_owned()).collect::<Vec<_>>());
        assert!(run(&["--register", "netscape"]).is_err());
        assert!(run(&["--register", "--root"]).is_err());
        assert!(run(&["--unregister", "chrome"]).is_err());
        assert!(
            run(&[
                "--register",
                "--root",
                "unused",
                "--path",
                "/no/such/program"
            ])
            .is_err()
        );
    }
}
