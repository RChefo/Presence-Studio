//! What this session offers, and how long the user has been away. Answers questions from other
//! threads without asking the display server, which might be slow to reply.

use super::{bus, monitor::Display};
use crate::AppWindow;
use presence_core::{Now, api::Capabilities};
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering::Relaxed};

/// Idle time after which the desktop is asked to report. Shorter pauses count as activity. The
/// shortest limit a user can set is one minute.
pub const AWAY_MS: u32 = 30_000;

/// Moment of the last input while the user is away, as time since boot. Zero while they are
/// active.
static LAST_INPUT: AtomicI64 = AtomicI64::new(0);

/// The desktop says which windows there are and which one is in front.
pub static WINDOWS: AtomicBool = AtomicBool::new(false);
pub static IDLE: AtomicBool = AtomicBool::new(false);
pub static LOCK: AtomicBool = AtomicBool::new(false);
pub static SHORTCUTS: AtomicBool = AtomicBool::new(false);

/// Milliseconds since boot, including sleep. Not affected by changes of the clock.
pub fn since_boot() -> i64 {
    let t = rustix::time::clock_gettime(rustix::time::ClockId::Boottime);
    t.tv_sec * 1000 + t.tv_nsec / 1_000_000
}

pub fn away(idle_ms: i64) {
    LAST_INPUT.store((since_boot() - idle_ms).max(1), Relaxed);
}

pub fn back() {
    LAST_INPUT.store(0, Relaxed);
}

/// Unix time of the last input. The desktop reports pauses and returns; nothing is asked here.
pub fn last_input_ms(now: &Now) -> i64 {
    match LAST_INPUT.load(Relaxed) {
        0 => now.unix_ms,
        at => now.unix_ms - (since_boot() - at).max(0),
    }
}

/// The window manager may have been started after the engine, so a "no" is checked again.
fn lists_windows() -> bool {
    if !WINDOWS.load(Relaxed) {
        let now = Display::open().is_some_and(|d| d.lists_windows());
        WINDOWS.store(now, Relaxed);
    }
    WINDOWS.load(Relaxed)
}

pub fn capabilities() -> Capabilities {
    let buses = bus::look();
    let windows = lists_windows();
    Capabilities {
        foreground: windows,
        launches: windows,
        idle: IDLE.load(Relaxed),
        lock: LOCK.load(Relaxed),
        media: buses.session,
        shortcuts: SHORTCUTS.load(Relaxed),
        tray: buses.tray,
    }
}

/// Applications with a window right now. One question to the display server, on request only.
/// Empty where the desktop does not tell.
pub fn open_apps() -> Vec<AppWindow> {
    match Display::open() {
        Some(Display::X11(mut x)) => x.apps(),
        Some(Display::Wayland(mut w)) => w.apps(),
        None => Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pauses_are_measured_from_the_last_input() {
        let now = super::super::now();
        assert_eq!(last_input_ms(&now), now.unix_ms);
        away(30_000);
        let idle = now.unix_ms - last_input_ms(&now);
        assert!((29_000..32_000).contains(&idle), "{idle}");
        back();
        assert_eq!(last_input_ms(&now), now.unix_ms);
    }
}
