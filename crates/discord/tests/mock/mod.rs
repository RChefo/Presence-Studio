//! A stand-in for Discord's end of the connection. It checks what the client sends; it proves
//! nothing about the real Discord client.

use serde_json::{Value, json};
use std::{
    io::{self, Read, Write},
    path::PathBuf,
    sync::atomic::{AtomicU32, Ordering},
};

static NEXT: AtomicU32 = AtomicU32::new(0);

pub fn unique_path() -> PathBuf {
    let name = format!(
        "ps-mock-{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    );
    if cfg!(windows) {
        PathBuf::from(format!(r"\\.\pipe\{name}"))
    } else {
        std::env::temp_dir().join(name)
    }
}

#[cfg(windows)]
mod sys {
    use std::{
        fs::File,
        io,
        os::windows::{ffi::OsStrExt, io::FromRawHandle},
        path::Path,
        ptr,
    };
    use windows_sys::Win32::{
        Foundation::*, Storage::FileSystem::PIPE_ACCESS_DUPLEX, System::Pipes::*,
    };

    pub type Stream = File;

    pub fn accept(path: &Path) -> io::Result<Stream> {
        let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
        // SAFETY: valid arguments; the handle is owned by the returned file.
        unsafe {
            let h = CreateNamedPipeW(
                wide.as_ptr(),
                PIPE_ACCESS_DUPLEX,
                PIPE_TYPE_BYTE | PIPE_WAIT,
                2,
                4096,
                4096,
                0,
                ptr::null(),
            );
            if h == INVALID_HANDLE_VALUE {
                return Err(io::Error::last_os_error());
            }
            let file = File::from_raw_handle(h);
            if ConnectNamedPipe(h, ptr::null_mut()) == 0 && GetLastError() != ERROR_PIPE_CONNECTED {
                return Err(io::Error::last_os_error());
            }
            Ok(file)
        }
    }
}

#[cfg(unix)]
mod sys {
    use std::{
        io,
        os::unix::net::{UnixListener, UnixStream},
        path::Path,
    };

    pub type Stream = UnixStream;

    pub fn accept(path: &Path) -> io::Result<Stream> {
        let _ = std::fs::remove_file(path);
        let listener = UnixListener::bind(path)?;
        let stream = listener.accept()?.0;
        let _ = std::fs::remove_file(path);
        Ok(stream)
    }
}

pub struct Peer(sys::Stream);

impl Peer {
    /// Wait for the client to connect.
    pub fn accept(path: &std::path::Path) -> Self {
        Self(sys::accept(path).expect("accept"))
    }

    /// Accept and complete the handshake.
    pub fn ready(path: &std::path::Path) -> Self {
        let mut p = Self::accept(path);
        let (op, hello) = p.read().unwrap();
        assert_eq!((op, &hello["v"]), (0, &json!(1)));
        assert!(hello["client_id"].is_string());
        p.send(1, &json!({ "cmd": "DISPATCH", "evt": "READY", "data": { "v": 1, "user": { "id": "1", "username": "tester" } } }));
        p
    }

    pub fn read(&mut self) -> io::Result<(u32, Value)> {
        let mut head = [0; 8];
        self.0.read_exact(&mut head)?;
        let word = |i: usize| u32::from_le_bytes(head[i..i + 4].try_into().unwrap());
        let mut body = vec![0; word(4) as usize];
        self.0.read_exact(&mut body)?;
        Ok((word(0), serde_json::from_slice(&body)?))
    }

    pub fn raw(&mut self, op: u32, body: &[u8]) -> Vec<u8> {
        [
            &op.to_le_bytes()[..],
            &(body.len() as u32).to_le_bytes(),
            body,
        ]
        .concat()
    }

    pub fn try_write(&mut self, bytes: &[u8]) -> io::Result<()> {
        self.0.write_all(bytes)
    }

    pub fn write(&mut self, bytes: &[u8]) {
        self.try_write(bytes).unwrap();
    }

    pub fn send(&mut self, op: u32, body: &Value) {
        let bytes = self.raw(op, body.to_string().as_bytes());
        self.write(&bytes);
    }

    /// Read one SET_ACTIVITY and answer it as Discord does.
    pub fn activity(&mut self) -> Value {
        let (op, v) = self.read().unwrap();
        assert_eq!((op, &v["cmd"]), (1, &json!("SET_ACTIVITY")));
        assert!(v["args"]["pid"].is_u64() && v["nonce"].is_string());
        self.send(1, &json!({ "cmd": "SET_ACTIVITY", "evt": null, "nonce": v["nonce"], "data": v["args"]["activity"] }));
        v["args"]["activity"].clone()
    }
}
