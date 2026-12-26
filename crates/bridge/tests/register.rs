//! Registration, always below a throwaway root and never in a real browser profile.

use presence_link::product::NATIVE_HOST;
use serde_json::Value;
use std::{path::Path, process::Command};

/// `PRESENCE_BRIDGE` names the program when these tests run on another machine.
fn bridge() -> String {
    std::env::var("PRESENCE_BRIDGE")
        .unwrap_or_else(|_| env!("CARGO_BIN_EXE_presence-bridge").into())
}

fn run(dir: &Path, args: &[&str]) -> (bool, String) {
    let out = Command::new(bridge())
        .args(args)
        .env("PRESENCE_STUDIO_DIR", dir)
        .output()
        .unwrap();
    (out.status.success(), String::from_utf8(out.stdout).unwrap())
}

fn check(file: &Path, firefox: bool) {
    let m: Value = serde_json::from_slice(&std::fs::read(file).unwrap()).unwrap();
    assert_eq!(m["name"], NATIVE_HOST);
    assert_eq!(Path::new(m["path"].as_str().unwrap()), Path::new(&bridge()));
    assert_eq!(m["allowed_extensions"].is_array(), firefox);
    assert_eq!(m["allowed_origins"].is_array(), !firefox);
}

#[cfg(windows)]
#[test]
fn registers_and_unregisters() {
    use windows_registry::CURRENT_USER;

    let dir = std::env::temp_dir().join(format!("ps-bridge-register-{}", std::process::id()));
    let root = format!("Software\\PresenceStudioTest-{}", std::process::id());
    let hosts = |vendor: &str| format!("{root}\\{vendor}\\NativeMessagingHosts");
    let vendors = ["Google\\Chrome", "Chromium", "Microsoft\\Edge", "Mozilla"];
    // Another program's host has to survive.
    CURRENT_USER
        .create(format!("{}\\com.example.other", hosts("Google\\Chrome")))
        .unwrap();

    let (ok, text) = run(&dir, &["--register", "--root", &root]);
    assert!(ok && text.lines().count() == 7, "{text}");
    for vendor in vendors {
        let file = CURRENT_USER
            .open(format!("{}\\{NATIVE_HOST}", hosts(vendor)))
            .unwrap()
            .get_string("")
            .unwrap();
        check(Path::new(&file), vendor == "Mozilla");
    }

    assert!(run(&dir, &["--unregister", "--root", &root]).0);
    for vendor in vendors {
        assert!(
            CURRENT_USER
                .open(format!("{}\\{NATIVE_HOST}", hosts(vendor)))
                .is_err()
        );
    }
    assert!(
        CURRENT_USER
            .open(format!("{}\\com.example.other", hosts("Google\\Chrome")))
            .is_ok()
    );
    assert!(!dir.join("native-messaging").exists());
    // Twice is fine.
    assert!(run(&dir, &["--unregister", "--root", &root]).0);

    // Only what was asked for.
    assert!(run(&dir, &["--register", "firefox", "--root", &root]).0);
    assert!(
        CURRENT_USER
            .open(format!("{}\\{NATIVE_HOST}", hosts("Mozilla")))
            .is_ok()
    );
    assert!(
        CURRENT_USER
            .open(format!("{}\\{NATIVE_HOST}", hosts("Google\\Chrome")))
            .is_err()
    );

    CURRENT_USER.remove_tree(&root).unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

#[cfg(unix)]
#[test]
fn registers_and_unregisters() {
    use std::fs;

    let dir = std::env::temp_dir().join(format!("ps-bridge-register-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    let home = dir.join("home");
    let root = home.to_str().unwrap();
    let mac = cfg!(target_os = "macos");
    let base = home.join(if mac {
        "Library/Application Support"
    } else {
        ".config"
    });
    let file = |folder: &str| {
        base.join(folder)
            .join("NativeMessagingHosts")
            .join(format!("{NATIVE_HOST}.json"))
    };
    let vivaldi = if mac { "Vivaldi" } else { "vivaldi" };
    let chrome = if mac {
        "Google/Chrome"
    } else {
        "google-chrome"
    };

    // Without names, only browsers this user has.
    fs::create_dir_all(base.join(vivaldi)).unwrap();
    let (ok, text) = run(&dir, &["--register", "--root", root]);
    assert!(ok && text == "Vivaldi: registered\n", "{text}");
    check(&file(vivaldi), false);
    assert!(!base.join(chrome).exists());

    // Brave reads Chrome's folder, even when there is no Chrome.
    assert!(run(&dir, &["--register", "brave", "--root", root]).0);
    check(&file(chrome), false);
    check(&file("BraveSoftware/Brave-Browser"), false);

    assert!(run(&dir, &["--unregister", "--root", root]).0);
    assert!(!file(vivaldi).exists() && !file(chrome).exists());
    assert!(run(&dir, &["--unregister", "--root", root]).0);
    fs::remove_dir_all(dir).unwrap();
}

#[cfg(target_os = "linux")]
#[test]
fn never_creates_the_old_firefox_folder() {
    use std::fs;

    let dir = std::env::temp_dir().join(format!("ps-bridge-firefox-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    let home = dir.join("home");
    let root = home.to_str().unwrap();
    let old = home
        .join(".mozilla/native-messaging-hosts")
        .join(format!("{NATIVE_HOST}.json"));
    let new = home
        .join(".config/mozilla/native-messaging-hosts")
        .join(format!("{NATIVE_HOST}.json"));

    assert!(run(&dir, &["--register", "firefox", "--root", root]).0);
    check(&new, true);
    assert!(!home.join(".mozilla").exists());

    fs::create_dir_all(home.join(".mozilla")).unwrap();
    assert!(run(&dir, &["--register", "firefox", "--root", root]).0);
    check(&old, true);
    assert!(run(&dir, &["--unregister", "--root", root]).0);
    assert!(!old.exists() && !new.exists());
    fs::remove_dir_all(dir).unwrap();
}
