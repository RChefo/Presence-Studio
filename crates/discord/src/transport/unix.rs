use super::Wake;
use std::{
    env,
    io::{self, Read, Write},
    os::{fd::AsRawFd, unix::net::UnixStream},
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};

pub struct Conn(UnixStream);

impl Conn {
    pub fn open(path: &Path) -> io::Result<Self> {
        let stream = UnixStream::connect(path)?;
        stream.set_write_timeout(Some(Duration::from_secs(5)))?;
        Ok(Self(stream))
    }

    pub fn write_all(&mut self, bytes: &[u8]) -> io::Result<()> {
        self.0.write_all(bytes)
    }
}

#[derive(Clone)]
pub struct Waker(Arc<UnixStream>);

impl Waker {
    pub fn wake(&self) {
        // A full pipe already holds a wake-up, so the error can be ignored.
        let _ = (&*self.0).write(&[1]);
    }
}

pub struct Waiter(UnixStream);

impl Waiter {
    pub fn new() -> io::Result<(Self, Waker)> {
        let (a, b) = UnixStream::pair()?;
        a.set_nonblocking(true)?;
        b.set_nonblocking(true)?;
        Ok((Self(a), Waker(Arc::new(b))))
    }

    pub fn wait(&mut self, conn: Option<&mut Conn>, timeout: Option<Duration>) -> io::Result<Wake> {
        let entry = |fd| libc::pollfd {
            fd,
            events: libc::POLLIN,
            revents: 0,
        };
        let mut fds = [
            entry(self.0.as_raw_fd()),
            entry(conn.as_ref().map_or(-1, |c| c.0.as_raw_fd())),
        ];
        // Round up, so a deadline is never polled for in a loop of zero-length waits.
        let ms = timeout.map_or(-1, |t| {
            t.as_micros().div_ceil(1000).min(i32::MAX as u128) as i32
        });
        // SAFETY: `fds` outlives the call and its length is passed with it. A negative fd is ignored.
        let n = unsafe { libc::poll(fds.as_mut_ptr(), fds.len() as libc::nfds_t, ms) };
        if n < 0 {
            let e = io::Error::last_os_error();
            return if e.kind() == io::ErrorKind::Interrupted {
                Ok(Wake::Woken)
            } else {
                Err(e)
            };
        }
        if let Some(conn) = conn.filter(|_| fds[1].revents != 0) {
            let mut buf = [0u8; 4096];
            return match conn.0.read(&mut buf)? {
                0 => Err(io::ErrorKind::ConnectionAborted.into()),
                n => Ok(Wake::Data(buf[..n].to_vec())),
            };
        }
        if fds[0].revents != 0 {
            let mut sink = [0u8; 64];
            while matches!(self.0.read(&mut sink), Ok(n) if n == sink.len()) {}
            return Ok(Wake::Woken);
        }
        Ok(Wake::Timeout)
    }
}

/// Every place Discord may listen, best first. The list of sandboxed locations follows
/// `discord-rich-presence` (MIT, Copyright (c) 2022 vionya).
pub fn candidates() -> Vec<PathBuf> {
    let base = ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"]
        .iter()
        .find_map(|k| env::var_os(k).filter(|v| !v.is_empty()))
        .map_or_else(|| PathBuf::from("/tmp"), PathBuf::from);
    let mut dirs = vec![base.clone()];
    if cfg!(target_os = "linux") {
        dirs.extend(
            [
                "app/com.discordapp.Discord",
                "app/com.discordapp.DiscordCanary",
                "app/dev.vencord.Vesktop",
                ".flatpak/com.discordapp.Discord/xdg-run",
                ".flatpak/dev.vencord.Vesktop/xdg-run",
                "snap.discord",
                "snap.discord-canary",
            ]
            .iter()
            .map(|d| base.join(d)),
        );
    }
    dirs.iter()
        .filter(|d| d.is_dir())
        .flat_map(|d| (0..10).map(|n| d.join(format!("discord-ipc-{n}"))))
        .collect()
}
