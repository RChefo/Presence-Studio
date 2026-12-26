//! macOS. Everything here comes from public notifications and needs no permission. It has been
//! type-checked but never run, because no Mac was available.

#[cfg(feature = "engine")]
mod event_loop;
#[cfg(feature = "engine")]
mod monitor;

pub use crate::unix::now;
#[cfg(feature = "engine")]
pub use {
    crate::hotkeys::Shortcuts,
    engine::{Media, capabilities, last_input_ms, open_apps},
    event_loop::{Loop, LoopWaker},
    monitor::Monitor,
};

#[cfg(feature = "engine")]
mod engine {
    use super::monitor::describe;
    use crate::{AppWindow, shell::Emit};
    use objc2_app_kit::{NSApplicationActivationPolicy, NSWorkspace};
    use objc2_core_graphics::{CGEventSource, CGEventSourceStateID, CGEventType};
    use presence_core::{Now, api::Capabilities};

    /// Any kind of input (`kCGAnyInputEventType`).
    const ANY_INPUT: CGEventType = CGEventType(u32::MAX);

    /// Unix time of the last input of the user.
    pub fn last_input_ms(now: &Now) -> i64 {
        let session = CGEventSourceStateID::CombinedSessionState;
        let seconds = CGEventSource::seconds_since_last_event_type(session, ANY_INPUT);
        now.unix_ms - (seconds.max(0.0) * 1000.0) as i64
    }

    pub fn capabilities() -> Capabilities {
        Capabilities {
            foreground: true,
            launches: true,
            idle: true,
            lock: true,
            media: false,
            shortcuts: true,
            tray: true,
        }
    }

    /// Applications that appear in the Dock.
    pub fn open_apps() -> Vec<AppWindow> {
        let regular = NSApplicationActivationPolicy::Regular;
        let running = NSWorkspace::sharedWorkspace().runningApplications();
        let apps = running.iter().filter(|a| a.activationPolicy() == regular);
        apps.filter_map(|a| describe(&a)).collect()
    }

    /// Since macOS 15.4 only programs signed by Apple can read what is playing.
    pub enum Media {}

    impl Media {
        pub fn start(_: Emit) -> Option<Self> {
            None
        }
    }
}
