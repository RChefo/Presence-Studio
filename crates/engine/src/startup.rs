//! Starting with the operating system. Nothing here runs without the user asking for it.

use auto_launch::{AutoLaunch, AutoLaunchBuilder};
use presence_link::product;

fn entry(name: &str) -> Result<AutoLaunch, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    // An AppImage runs from a temporary mount. Its own file is what has to be started.
    let image = std::env::var_os("APPIMAGE");
    let args: &[&str] = if image.is_some() {
        &["--engine", "--background"]
    } else {
        &["--background"]
    };
    let exe = image.map_or(exe, Into::into);
    let mut b = AutoLaunchBuilder::new();
    b.set_app_name(name)
        .set_app_path(&exe.to_string_lossy())
        .set_args(args);
    #[cfg(windows)]
    b.set_windows_enable_mode(auto_launch::WindowsEnableMode::CurrentUser);
    #[cfg(target_os = "macos")]
    b.set_macos_launch_mode(auto_launch::MacOSLaunchMode::LaunchAgent);
    b.build().map_err(|e| e.to_string())
}

/// Run the bridge's own command that tells browsers where it is.
pub fn browsers(on: bool) {
    static ONE_AT_A_TIME: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _turn = ONE_AT_A_TIME.lock();
    let name = format!("presence-bridge{}", std::env::consts::EXE_SUFFIX);
    let Ok(program) = std::env::current_exe().map(|e| e.with_file_name(&name)) else {
        return;
    };
    let mut c = std::process::Command::new(&program);
    c.arg(if on { "--register" } else { "--unregister" });
    // Browsers start the bridge long after an AppImage's temporary mount is gone.
    if std::env::var_os("APPIMAGE").is_some() {
        let copy = presence_link::data_dir().join(&name);
        if on && std::fs::copy(&program, &copy).is_ok() {
            c.arg("--path").arg(copy);
        } else if !on {
            let _ = std::fs::remove_file(copy);
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        c.creation_flags(CREATE_NO_WINDOW);
    }
    let _ = c.output();
}

pub fn is_enabled() -> bool {
    entry(product::NAME)
        .and_then(|e| e.is_enabled().map_err(|e| e.to_string()))
        .unwrap_or(false)
}

pub fn set(on: bool) -> Result<(), String> {
    change(product::NAME, on)
}

fn change(name: &str, on: bool) -> Result<(), String> {
    let e = entry(name)?;
    if on {
        return e.enable().map_err(|e| e.to_string());
    }
    e.disable().map_err(|e| e.to_string())?;
    #[cfg(windows)]
    forget_approval(name);
    Ok(())
}

/// Task Manager keeps its own on/off value per entry, which `auto-launch` leaves behind.
#[cfg(windows)]
fn forget_approval(name: &str) {
    if let Ok(key) = windows_registry::CURRENT_USER
        .options()
        .write()
        .open(APPROVED)
    {
        let _ = key.remove_value(name);
    }
}

#[cfg(windows)]
const APPROVED: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";

#[cfg(test)]
mod tests {
    /// Uses its own entry name and removes it again, so the user's startup list never changes.
    #[test]
    #[cfg_attr(target_os = "macos", ignore = "writes a launch agent")]
    fn the_entry_can_be_added_and_removed() {
        struct Clean(String);
        impl Drop for Clean {
            fn drop(&mut self) {
                let _ = super::change(&self.0, false);
            }
        }
        let name = Clean(format!("Presence Studio test {}", std::process::id()));
        let enabled = || super::entry(&name.0).unwrap().is_enabled().unwrap();
        assert!(!enabled());
        super::change(&name.0, true).unwrap();
        assert!(enabled());
        super::change(&name.0, false).unwrap();
        assert!(!enabled());
        #[cfg(windows)]
        {
            // A new account does not have this key yet, and then nothing can be left in it.
            let left = windows_registry::CURRENT_USER
                .open(super::APPROVED)
                .and_then(|key| key.get_value(&name.0));
            assert!(left.is_err(), "nothing may stay behind");
        }
    }
}
