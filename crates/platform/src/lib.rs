//! Operating system integration.
//!
//! The engine's main thread runs [`run`], which owns the native event loop, the tray icon, the
//! shortcuts and application detection. Other threads talk to it through [`Handle`]. All
//! detection is driven by operating system events; nothing here polls.

#[cfg(all(feature = "engine", any(windows, target_os = "macos")))]
mod hotkeys;
#[cfg(feature = "engine")]
mod shell;
#[cfg(unix)]
mod unix;

#[cfg(target_os = "linux")]
#[path = "linux/mod.rs"]
mod sys;
#[cfg(target_os = "macos")]
#[path = "macos/mod.rs"]
mod sys;
#[cfg(windows)]
#[path = "windows/mod.rs"]
mod sys;

#[cfg(feature = "engine")]
pub use shell::{Handle, Item, MediaInfo, OsEvent, Shell, TrayModel, TrayState, run};
/// What works in this session. Final once [`run`] has started; asking again later can change
/// the answer, for example when a panel with a tray appears.
#[cfg(feature = "engine")]
pub use sys::capabilities;
pub use sys::now;
/// Outside Windows both need the connections that the `engine` feature brings.
#[cfg(any(windows, feature = "engine"))]
pub use sys::{last_input_ms, open_apps};

/// A window's application, identified without reading its title or content.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AppWindow {
    /// Executable name on Windows, bundle identifier on macOS, window class or application id on
    /// Linux. Lower case.
    pub key: String,
    /// Path of the executable or bundle. Empty when unknown, which is always so on Wayland.
    pub path: String,
    /// Zero when unknown, which is always so on Wayland.
    pub pid: u32,
}

#[cfg(feature = "engine")]
mod ending {
    use std::{
        sync::{Condvar, Mutex, PoisonError},
        time::Duration,
    };

    static DONE: Mutex<bool> = Mutex::new(false);
    static TOLD: Condvar = Condvar::new();

    /// Everything is on disk, so the system may end this process.
    pub fn finished() {
        *DONE.lock().unwrap_or_else(PoisonError::into_inner) = true;
        TOLD.notify_all();
    }

    #[cfg_attr(
        not(windows),
        expect(dead_code, reason = "other systems wait by themselves")
    )]
    pub(crate) fn wait_until_finished(patience: Duration) {
        let done = DONE.lock().unwrap_or_else(PoisonError::into_inner);
        let _ = TOLD.wait_timeout_while(done, patience, |done| !*done);
    }
}
#[cfg(feature = "engine")]
pub use ending::finished;
#[cfg(all(feature = "engine", windows))]
pub(crate) use ending::wait_until_finished;
