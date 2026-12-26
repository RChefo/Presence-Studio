//! A connection and a waker that one thread can wait on together.
//!
//! `Waiter::wait` returns when bytes arrive, when another thread calls `Waker::wake`, or at the
//! timeout. While nothing happens the thread sleeps in the kernel.

#[cfg(unix)]
mod unix;
#[cfg(windows)]
mod windows;

#[cfg(unix)]
use unix as sys;
#[cfg(unix)]
pub use unix::{Conn, Waiter, Waker};
#[cfg(windows)]
use windows as sys;
#[cfg(windows)]
pub use windows::{Conn, Waiter, Waker};

/// Where Discord may be listening, best first. `PRESENCE_STUDIO_DISCORD` names one path instead:
/// for tests, and for sandboxes that put the socket somewhere unusual.
pub fn candidates() -> Vec<std::path::PathBuf> {
    match std::env::var_os("PRESENCE_STUDIO_DISCORD").filter(|p| !p.is_empty()) {
        Some(path) => vec![path.into()],
        None => sys::candidates(),
    }
}

pub enum Wake {
    /// Bytes from Discord. Empty never happens; a closed connection is an error.
    Data(Vec<u8>),
    Woken,
    Timeout,
}
