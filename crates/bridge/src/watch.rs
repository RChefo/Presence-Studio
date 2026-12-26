//! Sleep until something changes in a directory. The kernel does the waiting.

use std::{path::Path, time::Duration};

#[cfg(windows)]
mod imp {
    use super::*;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::{
        Foundation::{HANDLE, INVALID_HANDLE_VALUE},
        Storage::FileSystem::{
            FILE_NOTIFY_CHANGE_FILE_NAME, FILE_NOTIFY_CHANGE_LAST_WRITE,
            FindCloseChangeNotification, FindFirstChangeNotificationW,
        },
        System::Threading::WaitForSingleObject,
    };

    pub struct Watch(HANDLE);

    impl Watch {
        pub fn new(dir: &Path) -> Option<Self> {
            let path: Vec<u16> = dir.as_os_str().encode_wide().chain([0]).collect();
            // LAST_WRITE as well: a file left by a killed engine is overwritten, not created.
            let what = FILE_NOTIFY_CHANGE_FILE_NAME | FILE_NOTIFY_CHANGE_LAST_WRITE;
            // SAFETY: `path` ends in a zero and outlives the call.
            let handle = unsafe { FindFirstChangeNotificationW(path.as_ptr(), 0, what) };
            (handle != INVALID_HANDLE_VALUE).then_some(Self(handle))
        }

        pub fn wait(&self, longest: Duration) {
            // SAFETY: the handle is valid until `drop`.
            unsafe { WaitForSingleObject(self.0, longest.as_millis() as u32) };
        }
    }

    impl Drop for Watch {
        fn drop(&mut self) {
            // SAFETY: the handle came from FindFirstChangeNotificationW and is closed once.
            unsafe { FindCloseChangeNotification(self.0) };
        }
    }
}

#[cfg(target_os = "linux")]
mod imp {
    use super::*;
    use rustix::{
        event::{PollFd, PollFlags, poll},
        fd::OwnedFd,
        fs::{Timespec, inotify},
    };

    pub struct Watch(OwnedFd);

    impl Watch {
        pub fn new(dir: &Path) -> Option<Self> {
            let fd = inotify::init(inotify::CreateFlags::CLOEXEC).ok()?;
            let what = inotify::WatchFlags::CREATE
                | inotify::WatchFlags::MOVED_TO
                | inotify::WatchFlags::CLOSE_WRITE;
            inotify::add_watch(&fd, dir, what).ok()?;
            Some(Self(fd))
        }

        pub fn wait(&self, longest: Duration) {
            let limit = Timespec {
                tv_sec: longest.as_secs() as _,
                tv_nsec: longest.subsec_nanos() as _,
            };
            let _ = poll(&mut [PollFd::new(&self.0, PollFlags::IN)], Some(&limit));
        }
    }
}

#[cfg(target_os = "macos")]
mod imp {
    use super::*;
    use rustix::{
        buffer::spare_capacity,
        event::kqueue::{Event, EventFilter, EventFlags, VnodeEvents, kevent, kqueue},
        fd::{AsRawFd, OwnedFd},
        fs::{Mode, OFlags, open},
    };

    pub struct Watch {
        queue: OwnedFd,
        /// Watched by `queue`, so it has to stay open.
        dir: OwnedFd,
    }

    impl Watch {
        pub fn new(dir: &Path) -> Option<Self> {
            let dir = open(
                dir,
                OFlags::RDONLY | OFlags::DIRECTORY | OFlags::CLOEXEC,
                Mode::empty(),
            )
            .ok()?;
            Some(Self {
                queue: kqueue().ok()?,
                dir,
            })
        }

        pub fn wait(&self, longest: Duration) {
            let filter = EventFilter::Vnode {
                vnode: self.dir.as_raw_fd(),
                flags: VnodeEvents::WRITE,
            };
            let change = Event::new(
                filter,
                EventFlags::ADD | EventFlags::ONESHOT,
                std::ptr::null_mut(),
            );
            let mut out: Vec<Event> = Vec::with_capacity(1);
            // SAFETY: `self.dir` is open for as long as the queue exists.
            let _ = unsafe {
                kevent(
                    &self.queue,
                    &[change],
                    spare_capacity(&mut out),
                    Some(longest),
                )
            };
        }
    }
}

#[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
mod imp {
    use super::*;

    pub struct Watch;

    impl Watch {
        pub fn new(_: &Path) -> Option<Self> {
            None
        }
        pub fn wait(&self, _: Duration) {}
    }
}

pub use imp::Watch;

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, thread, time::Instant};

    #[test]
    fn wakes_for_a_new_and_for_a_replaced_file_and_gives_up_in_time() {
        let dir = std::env::temp_dir().join(format!("ps-bridge-watch-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("endpoint");
        // The engine puts a finished file in place. macOS does not report one that is rewritten.
        let rounds: &[bool] = if cfg!(target_os = "macos") {
            &[true, true]
        } else {
            &[true, true, false]
        };
        for &replace in rounds {
            let watch = Watch::new(&dir).unwrap();
            let f = file.clone();
            let writer = thread::spawn(move || {
                thread::sleep(Duration::from_millis(100));
                if replace {
                    let new = f.with_extension("new");
                    fs::write(&new, "x").unwrap();
                    fs::rename(new, f).unwrap();
                } else {
                    fs::write(f, "x").unwrap();
                }
            });
            let start = Instant::now();
            watch.wait(Duration::from_secs(20));
            assert!(start.elapsed() < Duration::from_secs(10));
            writer.join().unwrap();
        }
        let start = Instant::now();
        Watch::new(&dir).unwrap().wait(Duration::from_millis(50));
        assert!(start.elapsed() < Duration::from_secs(5));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_missing_directory_cannot_be_watched() {
        assert!(Watch::new(Path::new("/no/such/place")).is_none());
    }
}
