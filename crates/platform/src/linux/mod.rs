//! Linux. X11 and the Wayland compositors that list their windows to ordinary clients (sway,
//! Hyprland, niri, river, labwc, Wayfire) are supported in full. GNOME and KDE Plasma do not
//! tell applications on Wayland which window is in front, so detection is reported as missing
//! there.

#[cfg(feature = "engine")]
mod bus;
#[cfg(feature = "engine")]
mod event_loop;
#[cfg(feature = "engine")]
mod media;
#[cfg(feature = "engine")]
mod monitor;
#[cfg(feature = "engine")]
mod session;
#[cfg(feature = "engine")]
mod wayland;
#[cfg(feature = "engine")]
mod x11;

pub use crate::unix::now;
#[cfg(feature = "engine")]
pub use {
    event_loop::{Loop, LoopWaker},
    media::Media,
    monitor::{Monitor, Shortcuts},
    session::{capabilities, last_input_ms, open_apps},
};
