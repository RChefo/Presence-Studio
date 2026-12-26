//! Installs a prepared update on Windows. Runs as a copy of the engine beside the package, because
//! the installed programs are replaced.
//!
//! 1. The running engine ends. It saves everything first.
//! 2. The old programs and the user's files are copied.
//! 3. The installer runs, silently.
//! 4. All programs have to report the new version, and the new engine has to answer.
//! 5. If anything of that fails, the copies are put back and the old version starts again.

use crate::stop_running;
use presence_link::{data_dir, is_separate, product, update};
use std::{
    fs, io,
    path::Path,
    process::{Child, Command},
    thread,
    time::Duration,
};
use update::Plan;

const PROGRAMS: [&str; 3] = [
    "presence-engine.exe",
    "presence-bridge.exe",
    "presence-studio.exe",
];
/// Everything else that the installer writes.
const OTHER_FILES: [&str; 2] = ["uninstall.exe", "THIRD_PARTY_LICENSES.txt"];
const USER_FILES: [&str; 3] = ["library", "settings", "session"];
/// Times the whole thing is begun, counting the ones that were interrupted.
const TRIES: u32 = 3;
/// After this the old version is started as it is, whatever could be put back.
const LAST_TRY: u32 = 8;
const ASIDE: &str = "replaced";
const INSTALLER: Duration = Duration::from_secs(180);
const START: Duration = Duration::from_secs(30);

pub fn install() -> io::Result<()> {
    let data = data_dir();
    // Another program may hold the lock for a moment to see whether somebody works.
    let Some(lock) = again(|| update::lock(&data).transpose()).transpose()? else {
        return Ok(());
    };
    let Some(mut plan) = Plan::read(&data) else {
        return Ok(());
    };
    plan.tries += 1;
    again(|| Some(plan.write(&data))).transpose()?;
    after_restart(true);
    let _ = stop_running();

    let new = plan.tries <= TRIES
        && save(&data, &mut plan).is_ok()
        && run_installer(&data, &plan)
        && {
            plan.started = true;
            plan.write(&data).is_ok()
        }
        && start(&data, &plan, update::DONE, &plan.to);
    if new {
        shown_version(&plan.to);
    }
    if !new {
        let _ = stop_running();
        let back = !plan.saved || put_back(&data, &plan);
        if !back && plan.tries < LAST_TRY {
            // The programs may be mixed. The plan stays, so the next start or sign-in goes on.
            return Err(io::Error::other(
                "the old version could not be put back yet",
            ));
        }
        // After the last try it is whatever version is there.
        let engine = version_in(&plan.folder, PROGRAMS[0]).unwrap_or_default();
        start(&data, &plan, update::FAILED, &engine);
        if !back {
            plan.give_up(&data);
        }
    }
    if new || !plan.is_given_up() {
        Plan::remove(&data);
    }
    after_restart(false);
    // From here on programs may start again.
    drop(lock);
    if update::window_wanted(&data) {
        presence_link::hand_over_focus();
        let _ = Command::new(plan.folder.join(PROGRAMS[2])).spawn();
    }
    Ok(())
}

/// Try something for up to two seconds. `None` means the same as an error here: not yet.
fn again<T>(mut f: impl FnMut() -> Option<io::Result<T>>) -> Option<io::Result<T>> {
    for _ in 0..20 {
        if let Some(Ok(v)) = f() {
            return Some(Ok(v));
        }
        thread::sleep(Duration::from_millis(100));
    }
    f()
}

/// Copy files that are in a folder. One that fails does not keep the others from being copied.
fn copy_files(from: &Path, to: &Path, wanted: impl Fn(&str) -> bool) -> io::Result<()> {
    fs::create_dir_all(to)?;
    let mut result = Ok(());
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        if entry.file_type()?.is_file() && wanted(&entry.file_name().to_string_lossy()) {
            let copy = fs::read(entry.path())
                .and_then(|bytes| replace_file(&to.join(entry.file_name()), &bytes));
            result = result.and(copy);
        }
    }
    result
}

/// Windows does not write over a program that runs, but lets it be renamed.
fn replace_file(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if fs::read(path).is_ok_and(|now| now == bytes) {
        return Ok(());
    }
    update::write_safely(path, bytes).or_else(|_| {
        let aside = path.with_extension(ASIDE);
        let _ = fs::remove_file(&aside);
        fs::rename(path, &aside)?;
        update::write_safely(path, bytes)
    })
}

/// Programs that still ran when they were replaced.
pub fn remove_aside() {
    if let Ok(exe) = std::env::current_exe() {
        for name in PROGRAMS {
            let _ = fs::remove_file(exe.with_file_name(name).with_extension(ASIDE));
        }
    }
}

fn is_ours(name: &str) -> bool {
    PROGRAMS
        .iter()
        .chain(&OTHER_FILES)
        .any(|f| name.eq_ignore_ascii_case(f))
}

fn is_user_file(name: &str) -> bool {
    USER_FILES
        .iter()
        .any(|f| name.strip_prefix(f).is_some_and(|r| r.starts_with('.')))
}

fn save(data: &Path, plan: &mut Plan) -> io::Result<()> {
    // After an interruption the programs may already be mixed. The first copies are the good ones.
    if !plan.saved {
        copy_files(&plan.folder, &update::dir(data).join("old"), is_ours)?;
    }
    // The user may have gone on with the old version in between.
    if !plan.started {
        copy_files(data, &update::dir(data).join("user"), is_user_file)?;
    }
    if !plan.saved {
        plan.saved = true;
        plan.write(data)?;
    }
    Ok(())
}

fn version_in(folder: &Path, program: &str) -> Option<String> {
    update::version_of(&mut Command::new(folder.join(program)))
}

fn is_complete(folder: &Path, version: &str) -> bool {
    PROGRAMS
        .iter()
        .all(|p| version_in(folder, p).as_deref() == Some(version))
}

/// A browser can start the bridge again in the wrong moment, so there is a second try.
fn run_installer(data: &Path, plan: &Plan) -> bool {
    (0..2).any(|_| {
        let mut c = Command::new(update::package(data));
        c.args(["/S", "/UPDATE"]);
        // The place comes last and without quotes, whatever is in it.
        #[cfg(windows)]
        std::os::windows::process::CommandExt::raw_arg(
            &mut c,
            format!("/D={}", plan.folder.display()),
        );
        c.spawn()
            .and_then(|mut c| update::wait(&mut c, INSTALLER))
            .is_ok_and(|code| code == Some(0))
            && {
                write_through(&plan.folder);
                is_complete(&plan.folder, &plan.to)
            }
    })
}

/// The installer leaves it to Windows when its files reach the disk. The plan must not go before.
fn write_through(folder: &Path) {
    for name in PROGRAMS {
        let _ = again(|| {
            let file = fs::File::options().write(true).open(folder.join(name));
            Some(file.and_then(|f| f.sync_all()))
        });
    }
}

/// Whether the old version works again. Without the bridge only the browser extension is missing,
/// so the app does not wait for that for ever.
fn put_back(data: &Path, plan: &Plan) -> bool {
    let copies = update::dir(data);
    let mut back = false;
    // Something may hold a file for a moment.
    for _ in 0..60 {
        let _ = copy_files(&copies.join("old"), &plan.folder, is_ours);
        // The new version may have changed them, and the old one could not read that.
        let user = !plan.started || copy_files(&copies.join("user"), data, is_user_file).is_ok();
        // The files themselves and not what they say, because every program has to be the old one.
        let is_old = |p| {
            fs::read(copies.join("old").join(p))
                .is_ok_and(|old| fs::read(plan.folder.join(p)).is_ok_and(|now| now == old))
        };
        back = user && is_old(PROGRAMS[0]) && is_old(PROGRAMS[2]);
        if back && is_old(PROGRAMS[1]) {
            break;
        }
        thread::sleep(Duration::from_millis(500));
    }
    shown_version(&plan.from);
    back
}

/// Start the engine and see whether it answers. One that does not is ended.
fn start(data: &Path, plan: &Plan, what: &str, version: &str) -> bool {
    let engine = Command::new(plan.folder.join(PROGRAMS[0]))
        .args(["--background", what, &plan.to])
        .spawn();
    let Ok(mut engine): io::Result<Child> = engine else {
        return false;
    };
    let good = update::is_healthy(data, version, START);
    if !good {
        let _ = engine.kill();
        let _ = engine.wait();
    }
    good
}

/// If the computer loses power now, the updater goes on at the next sign-in. Windows removes such
/// an entry by itself when it runs it.
fn after_restart(on: bool) {
    #[cfg(windows)]
    if !is_separate()
        && let Ok(exe) = std::env::current_exe()
        && let Ok(key) = windows_registry::CURRENT_USER
            .create(r"Software\Microsoft\Windows\CurrentVersion\RunOnce")
    {
        let name = format!("{} update", product::NAME);
        let _ = if on {
            let command = format!("\"{}\" {}", exe.display(), update::INSTALL);
            let written = key.set_string(&name, command);
            flush(&key);
            written
        } else {
            key.remove_value(&name)
        };
    }
    #[cfg(not(windows))]
    let _ = (on, is_separate(), product::NAME);
}

/// Windows would write a change to the disk some time later, and the power may be gone by then.
#[cfg(windows)]
fn flush(key: &windows_registry::Key) {
    // SAFETY: the key is open as long as it is borrowed.
    unsafe { windows_sys::Win32::System::Registry::RegFlushKey(key.as_raw()) };
}

/// The number in the list of installed apps. The installer writes it, too, but it could be lost if the
/// power goes soon after that, and it is wrong when the old version is put back.
fn shown_version(version: &str) {
    #[cfg(windows)]
    if !is_separate()
        && let Ok(key) = windows_registry::CURRENT_USER
            .options()
            .read()
            .write()
            .open(format!(
                r"Software\Microsoft\Windows\CurrentVersion\Uninstall\{}",
                product::NAME
            ))
    {
        let _ = key.set_string("DisplayVersion", version);
        flush(&key);
    }
    #[cfg(not(windows))]
    let _ = version;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_users_files_are_copied() {
        for name in [
            "library.json",
            "library.bak",
            "settings.json",
            "session.new",
        ] {
            assert!(is_user_file(name), "{name}");
        }
        for name in ["engine.lock", "endpoint", "library", "libraryx.json"] {
            assert!(!is_user_file(name), "{name}");
        }
    }

    #[test]
    fn the_first_copies_are_kept_and_put_back() {
        let d = std::env::temp_dir().join(format!("ps-updater-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        let (data, folder) = (d.join("data"), d.join("app"));
        fs::create_dir_all(update::dir(&data)).unwrap();
        fs::create_dir_all(&folder).unwrap();
        let program = folder.join(PROGRAMS[1]);
        fs::write(&program, "old").unwrap();
        fs::write(folder.join("of-somebody-else.txt"), "x").unwrap();
        fs::write(data.join("library.json"), "mine").unwrap();
        fs::write(data.join("endpoint"), "x").unwrap();
        let mut plan = Plan {
            from: "1".into(),
            to: "2".into(),
            folder,
            ..Plan::default()
        };
        save(&data, &mut plan).unwrap();
        assert!(plan.saved && Plan::read(&data).unwrap().saved);
        // Interrupted while the installer was writing, then begun again.
        fs::write(&program, "ha").unwrap();
        fs::write(data.join("library.json"), "mine, later").unwrap();
        save(&data, &mut plan).unwrap();
        plan.started = true;
        fs::write(data.join("library.json"), "of the new version").unwrap();
        save(&data, &mut plan).unwrap();
        let copies = update::dir(&data);
        assert!(!copies.join("user/endpoint").exists());
        assert_eq!(
            fs::read_to_string(copies.join("user/library.json")).unwrap(),
            "mine, later"
        );
        assert!(!copies.join("old/of-somebody-else.txt").exists());
        copy_files(&copies.join("old"), &plan.folder, is_ours).unwrap();
        assert_eq!(fs::read_to_string(&program).unwrap(), "old");
        fs::remove_dir_all(d).unwrap();
    }
}
