use super::Wake;
use std::{
    io,
    os::windows::{
        ffi::OsStrExt,
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
    },
    path::{Path, PathBuf},
    ptr,
    sync::Arc,
    time::Duration,
};
use windows_sys::Win32::{
    Foundation::*,
    Storage::FileSystem::*,
    System::{IO::*, Threading::*},
};

const WRITE_TIMEOUT_MS: u32 = 5_000;

fn event(manual: bool) -> io::Result<OwnedHandle> {
    // SAFETY: null attributes and name are allowed. The new handle has no other owner.
    unsafe {
        let h = CreateEventW(ptr::null(), manual.into(), 0, ptr::null());
        if h.is_null() {
            Err(io::Error::last_os_error())
        } else {
            Ok(OwnedHandle::from_raw_handle(h))
        }
    }
}

fn raw(h: &OwnedHandle) -> HANDLE {
    h.as_raw_handle()
}

/// Memory the kernel writes to while a read is pending. Boxed so it never moves.
struct Pending {
    overlapped: OVERLAPPED,
    buffer: [u8; 4096],
}

/// A named pipe opened for overlapped I/O. A synchronous handle would serialise the waiting
/// read with every write and block forever.
pub struct Conn {
    pipe: OwnedHandle,
    read_event: OwnedHandle,
    write_event: OwnedHandle,
    pending: Box<Pending>,
    reading: bool,
}

// SAFETY: the raw pointers inside OVERLAPPED refer to handles owned by this value.
unsafe impl Send for Conn {}

impl Conn {
    pub fn open(path: &Path) -> io::Result<Self> {
        let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
        // SAFETY: `wide` is null terminated. SECURITY_IDENTIFICATION stops a process that squats
        // on the pipe name from impersonating the user.
        let pipe = unsafe {
            let h = CreateFileW(
                wide.as_ptr(),
                GENERIC_READ | GENERIC_WRITE,
                0,
                ptr::null(),
                OPEN_EXISTING,
                FILE_FLAG_OVERLAPPED | SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION,
                ptr::null_mut(),
            );
            if h == INVALID_HANDLE_VALUE {
                return Err(io::Error::last_os_error());
            }
            OwnedHandle::from_raw_handle(h)
        };
        // SAFETY: OVERLAPPED is plain data for which all zeroes is the documented initial state.
        let overlapped = unsafe { std::mem::zeroed() };
        Ok(Self {
            pipe,
            read_event: event(true)?,
            write_event: event(true)?,
            pending: Box::new(Pending {
                overlapped,
                buffer: [0; 4096],
            }),
            reading: false,
        })
    }

    /// Make sure a read is waiting in the kernel. Its completion sets `read_event`.
    fn start_read(&mut self) -> io::Result<()> {
        if self.reading {
            return Ok(());
        }
        let p = &mut *self.pending;
        p.overlapped.hEvent = raw(&self.read_event);
        // SAFETY: the buffer and OVERLAPPED are boxed and stay alive until the read completes;
        // `Drop` cancels and waits for it.
        let ok = unsafe {
            ReadFile(
                raw(&self.pipe),
                p.buffer.as_mut_ptr(),
                p.buffer.len() as u32,
                ptr::null_mut(),
                &mut p.overlapped,
            )
        };
        if ok == 0 {
            let e = io::Error::last_os_error();
            if e.raw_os_error() != Some(ERROR_IO_PENDING as i32) {
                return Err(e);
            }
        }
        self.reading = true;
        Ok(())
    }

    fn finish_read(&mut self) -> io::Result<Vec<u8>> {
        let mut n = 0;
        self.reading = false;
        // SAFETY: called after `read_event` was signalled, so the operation has completed.
        if unsafe { GetOverlappedResult(raw(&self.pipe), &self.pending.overlapped, &mut n, 0) } == 0
        {
            return Err(io::Error::last_os_error());
        }
        if n == 0 {
            return Err(io::ErrorKind::ConnectionAborted.into());
        }
        Ok(self.pending.buffer[..n as usize].to_vec())
    }

    pub fn write_all(&mut self, mut bytes: &[u8]) -> io::Result<()> {
        while !bytes.is_empty() {
            let mut n = 0;
            // SAFETY: `ov` and `bytes` outlive the operation, which is finished or cancelled and
            // waited for before this block ends.
            unsafe {
                let mut ov: OVERLAPPED = std::mem::zeroed();
                ov.hEvent = raw(&self.write_event);
                let pipe = raw(&self.pipe);
                if WriteFile(
                    pipe,
                    bytes.as_ptr(),
                    bytes.len() as u32,
                    ptr::null_mut(),
                    &mut ov,
                ) == 0
                {
                    let e = io::Error::last_os_error();
                    if e.raw_os_error() != Some(ERROR_IO_PENDING as i32) {
                        return Err(e);
                    }
                    if WaitForSingleObject(raw(&self.write_event), WRITE_TIMEOUT_MS)
                        != WAIT_OBJECT_0
                    {
                        CancelIoEx(pipe, &ov);
                    }
                }
                if GetOverlappedResult(pipe, &ov, &mut n, 1) == 0 {
                    return Err(io::Error::last_os_error());
                }
            }
            bytes = &bytes[n as usize..];
        }
        Ok(())
    }
}

impl Drop for Conn {
    fn drop(&mut self) {
        if self.reading {
            let mut n = 0;
            // SAFETY: cancels the pending read and waits, so the kernel no longer uses the box.
            unsafe {
                CancelIoEx(raw(&self.pipe), &self.pending.overlapped);
                GetOverlappedResult(raw(&self.pipe), &self.pending.overlapped, &mut n, 1);
            }
        }
    }
}

#[derive(Clone)]
pub struct Waker(Arc<OwnedHandle>);

impl Waker {
    pub fn wake(&self) {
        // SAFETY: the event handle is owned by the Arc.
        unsafe { SetEvent(raw(&self.0)) };
    }
}

pub struct Waiter(Arc<OwnedHandle>);

impl Waiter {
    pub fn new() -> io::Result<(Self, Waker)> {
        let e = Arc::new(event(false)?);
        Ok((Self(e.clone()), Waker(e)))
    }

    pub fn wait(
        &mut self,
        mut conn: Option<&mut Conn>,
        timeout: Option<Duration>,
    ) -> io::Result<Wake> {
        let mut handles = [raw(&self.0), ptr::null_mut()];
        let mut count = 1;
        if let Some(c) = &mut conn {
            c.start_read()?;
            handles[1] = raw(&c.read_event);
            count = 2;
        }
        // Round up, so a deadline is never polled for in a loop of zero-length waits.
        let ms = timeout.map_or(INFINITE, |t| {
            t.as_micros().div_ceil(1000).min(u128::from(INFINITE - 1)) as u32
        });
        // SAFETY: the first `count` handles are valid for the duration of the call.
        match unsafe { WaitForMultipleObjects(count, handles.as_ptr(), 0, ms) } {
            WAIT_OBJECT_0 => Ok(Wake::Woken),
            WAIT_TIMEOUT => Ok(Wake::Timeout),
            r if r == WAIT_OBJECT_0 + 1 => match conn {
                Some(c) => c.finish_read().map(Wake::Data),
                None => Ok(Wake::Woken),
            },
            _ => Err(io::Error::last_os_error()),
        }
    }
}

pub fn candidates() -> Vec<PathBuf> {
    (0..10)
        .map(|n| PathBuf::from(format!(r"\\.\pipe\discord-ipc-{n}")))
        .collect()
}
