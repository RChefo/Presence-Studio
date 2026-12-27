//! The local connection between the engine, the interface and integrations.
//!
//! One JSON object per line over a named pipe (Windows) or a Unix socket, reachable only by the
//! current user. The first line is a [`Hello`]. The wire format is documented in
//! `docs/PROTOCOL.md`, because the editor extension implements it as well.

#[cfg(windows)]
mod owner;
pub mod product;
pub mod update;

use interprocess::local_socket::{self as ls, GenericFilePath, ToFsName, prelude::*};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    hash::{BuildHasher, Hasher, RandomState},
    io::{self, BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    sync::Arc,
    time::{Duration, Instant},
};

pub const PROTOCOL: u32 = 1;
/// Longest line accepted from an integration.
pub const SOURCE_LINE: usize = 32 * 1024;
/// Longest line accepted from the interface, which may import a whole library.
pub const INTERFACE_LINE: usize = 32 * 1024 * 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Role {
    /// Full control: the interface.
    Interface,
    /// Full control for one short task, such as the installer ending the engine. Not a window, so
    /// nothing happens when it leaves.
    Helper,
    /// Reports editor activity and can do nothing else.
    Editor,
    /// Reports browser activity and can do nothing else.
    Browser,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Hello {
    pub protocol: u32,
    pub role: Role,
    /// Name shown to the user, such as `Visual Studio Code`.
    pub name: String,
}

/// Where the engine keeps its files. `PRESENCE_STUDIO_DIR` overrides it for tests, and a
/// portable copy keeps them beside its programs.
pub fn data_dir() -> PathBuf {
    if let Some(dir) = std::env::var_os("PRESENCE_STUDIO_DIR").filter(|d| !d.is_empty()) {
        return dir.into();
    }
    if let Some(dir) = portable_dir() {
        return dir;
    }
    let env = |k: &str| {
        std::env::var_os(k)
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
    };
    if cfg!(windows) {
        env("LOCALAPPDATA")
            .unwrap_or_else(std::env::temp_dir)
            .join(product::IDENTIFIER)
    } else if cfg!(target_os = "macos") {
        env("HOME")
            .unwrap_or_else(std::env::temp_dir)
            .join("Library/Application Support")
            .join(product::NAME)
    } else {
        env("XDG_DATA_HOME")
            .or_else(|| env("HOME").map(|h| h.join(".local/share")))
            .unwrap_or_else(std::env::temp_dir)
            .join(product::SLUG)
    }
}

/// A file with this name next to the programs keeps all data beside them, for use without
/// installation, for example on a USB drive.
pub const PORTABLE_MARKER: &str = "portable.txt";

/// The same for a build to try out beside an installed release. It also leaves alone what the
/// system and the browsers know about that release.
pub const PREVIEW_MARKER: &str = "preview.txt";

fn marked(marker: &str) -> Option<PathBuf> {
    let folder = std::env::current_exe().ok()?.parent()?.to_owned();
    (cfg!(windows) && folder.join(marker).is_file()).then_some(folder)
}

/// The data folder of a portable copy or a preview, or `None` for an installed one.
pub fn portable_dir() -> Option<PathBuf> {
    marked(PORTABLE_MARKER)
        .or_else(|| marked(PREVIEW_MARKER))
        .map(|folder| folder.join("data"))
}

/// Whether this copy must not touch what the system knows about the installed one: a preview, or a
/// copy that was given a data folder through the environment, as tests are.
pub fn is_separate() -> bool {
    std::env::var_os("PRESENCE_STUDIO_DIR").is_some_and(|d| !d.is_empty())
        || marked(PREVIEW_MARKER).is_some()
}

/// FNV-1a. Only used to give each data directory its own name.
fn hash(text: &str) -> u64 {
    text.bytes().fold(0xcbf2_9ce4_8422_2325, |h, b| {
        (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3)
    })
}

/// An address for a new server. On Windows every program can see and take pipe names, so it has a
/// part that nobody can know in advance. On other systems folder permissions protect the socket.
fn new_endpoint(dir: &Path) -> PathBuf {
    if cfg!(windows) {
        let random = || RandomState::new().build_hasher().finish();
        return PathBuf::from(format!(
            r"\\.\pipe\{}-{:016x}{:016x}",
            product::SLUG,
            random(),
            random()
        ));
    }
    // Socket paths are limited to about 100 bytes, so long directories use the runtime dir.
    let near = dir.join("engine.sock");
    if near.as_os_str().len() < 100 {
        near
    } else {
        let base =
            std::env::var_os("XDG_RUNTIME_DIR").map_or_else(std::env::temp_dir, PathBuf::from);
        base.join(format!(
            "{}-{:016x}.sock",
            product::SLUG,
            hash(&dir.to_string_lossy())
        ))
    }
}

/// File that tells clients where to connect. Only the user can write to its folder.
pub fn endpoint_file(dir: &Path) -> PathBuf {
    dir.join("endpoint")
}

pub struct Server {
    listener: ls::Listener,
    file: PathBuf,
}

impl Server {
    /// The caller has to hold the instance lock of `dir`, so a leftover socket is stale.
    pub fn bind(dir: &Path) -> io::Result<Self> {
        let path = new_endpoint(dir);
        if cfg!(unix) {
            let _ = fs::remove_file(&path);
        }
        let options =
            ls::ListenerOptions::new().name(path.as_path().to_fs_name::<GenericFilePath>()?);
        #[cfg(windows)]
        let options = {
            use interprocess::os::windows::{
                local_socket::ListenerOptionsExt, security_descriptor::SecurityDescriptor,
            };
            // Full access for the owner and the system, nothing for anyone else.
            options.security_descriptor(SecurityDescriptor::deserialize(widestring::u16cstr!(
                "D:P(A;;GA;;;OW)(A;;GA;;;SY)"
            ))?)
        };
        let listener = options.create_sync()?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&path, fs::Permissions::from_mode(0o600))?;
        }
        let file = endpoint_file(dir);
        // In one step, because clients watch for this file.
        let new = file.with_extension("new");
        fs::write(&new, path.to_string_lossy().as_bytes())?;
        let mut tries = 0;
        while let Err(e) = fs::rename(&new, &file) {
            // On Windows, a program that reads the old file holds it for a moment.
            tries += 1;
            if tries > 50 {
                return Err(e);
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        Ok(Self { listener, file })
    }

    pub fn accept(&self) -> io::Result<(Reader, Writer)> {
        self.listener.accept().map(split)
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.file);
    }
}

fn split(stream: ls::Stream) -> (Reader, Writer) {
    let stream = Arc::new(stream);
    (
        Reader {
            inner: BufReader::with_capacity(4096, Half(stream.clone())),
            limit: SOURCE_LINE,
        },
        Writer(stream),
    )
}

/// Connect to the engine of `dir`.
pub fn connect(dir: &Path, hello: &Hello) -> io::Result<(Reader, Writer)> {
    let path = PathBuf::from(fs::read_to_string(endpoint_file(dir))?.trim());
    if cfg!(windows) && !path.starts_with(r"\\.\pipe\") {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let stream = ls::Stream::connect(path.as_path().to_fs_name::<GenericFilePath>()?)?;
    // The file can be left over from an engine that was killed, and its address taken since.
    #[cfg(windows)]
    if !owner::is_trusted(&stream) {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    let (mut r, mut w) = split(stream);
    r.limit = INTERFACE_LINE;
    w.send(hello)?;
    Ok((r, w))
}

/// Connect, waiting for an engine that is starting.
pub fn connect_within(
    dir: &Path,
    hello: &Hello,
    patience: Duration,
) -> io::Result<(Reader, Writer)> {
    let end = Instant::now() + patience;
    loop {
        match connect(dir, hello) {
            Err(_) if Instant::now() < end => std::thread::sleep(Duration::from_millis(15)),
            result => return result,
        }
    }
}

/// Folder of the browser component that draws the window.
pub fn window_data(dir: &Path) -> PathBuf {
    dir.join("webview")
}

const FORGET: &str = "forget-window";

/// Delete what the window's browser component has stored. An open window still uses it, so the rest
/// is left to [`finish_forgetting`].
pub fn forget_window(dir: &Path) {
    if window_data(dir).exists() && fs::write(dir.join(FORGET), "").is_ok() {
        finish_forgetting(dir);
    }
}

/// Finish [`forget_window`]. Called before a window opens and when the engine starts.
pub fn finish_forgetting(dir: &Path) {
    let marker = dir.join(FORGET);
    if marker.exists() {
        match fs::remove_dir_all(window_data(dir)) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => {}
            _ => drop(fs::remove_file(marker)),
        }
    }
}

/// Windows lets only the process the user last touched raise a window. Pass that right on, so the
/// interface can come to the front when this process asks it to.
pub fn hand_over_focus() {
    #[cfg(windows)]
    // SAFETY: no pointers; failure only means that the window flashes instead.
    unsafe {
        windows_sys::Win32::UI::WindowsAndMessaging::AllowSetForegroundWindow(u32::MAX);
    }
}

struct Half(Arc<ls::Stream>);

impl Read for Half {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        (&*self.0).read(buf)
    }
}

pub struct Reader {
    inner: BufReader<Half>,
    pub limit: usize,
}

impl Reader {
    /// The next line, or `None` when the other side is gone.
    pub fn line(&mut self) -> io::Result<Option<Vec<u8>>> {
        let mut line = Vec::new();
        let n = (&mut self.inner)
            .take(self.limit as u64 + 1)
            .read_until(b'\n', &mut line)?;
        if n > self.limit {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "line too long"));
        }
        if line.pop_if(|b| *b == b'\n').is_none() {
            return Ok(None);
        }
        Ok(Some(line))
    }

    pub fn receive<T: serde::de::DeserializeOwned>(&mut self) -> io::Result<Option<T>> {
        self.line()?
            .map(|l| serde_json::from_slice(&l).map_err(io::Error::other))
            .transpose()
    }
}

/// Last line the engine sends to a client that read too slowly and was dropped. The client should
/// close the connection and open a new one.
pub const RECONNECT: &[u8] = br#"{"event":"reconnect"}"#;

pub struct Writer(Arc<ls::Stream>);

impl Writer {
    pub fn send(&mut self, message: &impl Serialize) -> io::Result<()> {
        let mut line = serde_json::to_vec(message)?;
        line.push(b'\n');
        self.raw(&line)
    }

    /// Send a line that already ends in a line break.
    pub fn raw(&mut self, line: &[u8]) -> io::Result<()> {
        (&*self.0).write_all(line)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("ps-link-{name}-{}", std::process::id()));
        fs::create_dir_all(&d).unwrap();
        d
    }

    fn hello() -> Hello {
        Hello {
            protocol: PROTOCOL,
            role: Role::Editor,
            name: "Test".into(),
        }
    }

    #[test]
    fn both_directions_work_while_the_other_side_waits() {
        let d = dir("duplex");
        let server = Server::bind(&d).unwrap();
        assert!(endpoint_file(&d).exists());
        let dd = d.clone();
        let client = std::thread::spawn(move || {
            let (mut r, mut w) = connect(&dd, &hello()).unwrap();
            // Block in a read on one thread and write from another: this is what deadlocks on a
            // synchronous pipe handle.
            let reading = std::thread::spawn(move || r.receive::<String>().unwrap());
            std::thread::sleep(Duration::from_millis(50));
            w.send(&"from client").unwrap();
            reading.join().unwrap()
        });
        let (mut r, mut w) = server.accept().unwrap();
        assert_eq!(r.receive::<Hello>().unwrap(), Some(hello()));
        assert_eq!(r.receive::<String>().unwrap().unwrap(), "from client");
        w.send(&"from server").unwrap();
        assert_eq!(client.join().unwrap().unwrap(), "from server");
        drop(server);
        assert!(!endpoint_file(&d).exists());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    #[cfg(windows)]
    fn an_address_is_new_every_time_and_only_ours_is_trusted() {
        let d = dir("address");
        let address = |d: &Path| fs::read_to_string(endpoint_file(d)).unwrap();
        let server = Server::bind(&d).unwrap();
        let first = address(&d);
        drop(server);
        let server = Server::bind(&d).unwrap();
        assert_ne!(address(&d), first);
        drop(server);
        assert!(connect(&d, &hello()).is_err(), "no engine");
        // Something that is not even a pipe of this computer.
        fs::write(endpoint_file(&d), r"\\server\pipe\x").unwrap();
        assert_eq!(
            connect(&d, &hello()).err().unwrap().kind(),
            io::ErrorKind::InvalidData
        );
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn the_data_of_the_window_is_deleted_later_if_it_is_in_use() {
        let d = dir("forget");
        forget_window(&d);
        assert!(!d.join(FORGET).exists(), "there was nothing");
        fs::create_dir_all(window_data(&d).join("deep")).unwrap();
        fs::write(window_data(&d).join("deep/file"), "x").unwrap();
        forget_window(&d);
        assert!(!window_data(&d).exists() && !d.join(FORGET).exists());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn oversized_and_unfinished_lines_are_refused() {
        let d = dir("limits");
        let server = Server::bind(&d).unwrap();
        let dd = d.clone();
        std::thread::spawn(move || {
            let (_r, mut w) = connect(&dd, &hello()).unwrap();
            let _ = w.raw(&vec![b'x'; SOURCE_LINE + 10]);
            let (_r, mut w) = connect(&dd, &hello()).unwrap();
            w.raw(b"{\"half\":").unwrap();
        });
        let (mut r, _w) = server.accept().unwrap();
        r.line().unwrap();
        assert_eq!(r.line().unwrap_err().kind(), io::ErrorKind::InvalidData);
        drop(r);
        let (mut r, _w) = server.accept().unwrap();
        r.line().unwrap();
        assert_eq!(r.line().unwrap(), None);
        fs::remove_dir_all(d).unwrap();
    }
}
