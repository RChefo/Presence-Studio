//! Application detection from window events and process exits.

use super::{event_loop::Loop, from_window, open_apps};
use crate::{
    AppWindow,
    shell::{Emit, OsEvent},
};
use std::{
    cell::RefCell,
    collections::{HashMap, HashSet},
    ffi::c_void,
    ptr,
    sync::{Arc, Mutex, PoisonError},
};
use windows_sys::Win32::{
    Foundation::*,
    System::Threading::*,
    UI::{Accessibility::*, WindowsAndMessaging::*},
};

thread_local! {
    /// Window event callbacks have no user pointer. They run on the thread that installed the
    /// hook, so a thread-local is enough.
    static ACTIVE: RefCell<Option<Arc<Watch>>> = const { RefCell::new(None) };
}

struct Watch {
    emit: Emit,
    keys: HashSet<String>,
    /// Watched processes that are open, by process.
    open: Mutex<HashMap<u32, Process>>,
}

struct Process {
    key: String,
    handle: isize,
    wait: isize,
    _context: Box<Exit>,
}

struct Exit {
    watch: std::sync::Weak<Watch>,
    pid: u32,
}

impl Watch {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<u32, Process>> {
        self.open.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Follow a process until it exits, if its application is watched. Returns whether it is the
    /// first one of that application.
    fn track(self: &Arc<Self>, app: &AppWindow) -> bool {
        // Held until the process is in the list. If it exits right now, `exited` waits for that.
        let mut open = self.lock();
        if !self.keys.contains(&app.key) || open.contains_key(&app.pid) {
            return false;
        }
        let context = Box::new(Exit {
            watch: Arc::downgrade(self),
            pid: app.pid,
        });
        let mut wait = ptr::null_mut();
        // SAFETY: `context` is stored next to the wait and dropped only after the wait has been
        // unregistered, or after its single callback ran.
        let handle = unsafe {
            let handle = OpenProcess(PROCESS_SYNCHRONIZE, 0, app.pid);
            if handle.is_null() {
                return false;
            }
            let data = &*context as *const Exit as *const c_void;
            let flags = WT_EXECUTEONLYONCE | WT_EXECUTEINWAITTHREAD;
            if RegisterWaitForSingleObject(&mut wait, handle, Some(exited), data, INFINITE, flags)
                == 0
            {
                CloseHandle(handle);
                return false;
            }
            handle
        };
        let first = !open.values().any(|p| p.key == app.key);
        let p = Process {
            key: app.key.clone(),
            handle: handle as isize,
            wait: wait as isize,
            _context: context,
        };
        open.insert(app.pid, p);
        first
    }

    fn opened(self: &Arc<Self>, app: &AppWindow) {
        if self.track(app) {
            (self.emit)(OsEvent::Opened(app.key.clone()));
        }
    }
}

unsafe extern "system" fn exited(context: *mut c_void, _timed_out: bool) {
    // SAFETY: see `track`.
    let exit = unsafe { &*(context as *const Exit) };
    let (Some(watch), pid) = (exit.watch.upgrade(), exit.pid) else {
        return;
    };
    let gone = {
        let mut open = watch.lock();
        open.remove(&pid).map(|p| {
            // SAFETY: closes what `track` opened. Unregistering inside the callback must not
            // block, which is what the plain variant guarantees.
            unsafe {
                UnregisterWait(p.wait as HANDLE);
                CloseHandle(p.handle as HANDLE);
            }
            let last = !open.values().any(|o| o.key == p.key);
            (p, last)
        })
    };
    // The entry owns `exit`, so it is dropped last.
    if let Some((p, true)) = &gone {
        (watch.emit)(OsEvent::Closed(p.key.clone()));
    }
}

impl Drop for Watch {
    fn drop(&mut self) {
        for (_, p) in self
            .open
            .get_mut()
            .unwrap_or_else(PoisonError::into_inner)
            .drain()
        {
            // SAFETY: waits for a running callback to finish, so its context can be freed.
            unsafe {
                UnregisterWaitEx(p.wait as HANDLE, INVALID_HANDLE_VALUE);
                CloseHandle(p.handle as HANDLE);
            }
        }
    }
}

unsafe extern "system" fn window_event(
    _: HWINEVENTHOOK,
    _: u32,
    hwnd: HWND,
    object: i32,
    child: i32,
    _: u32,
    _: u32,
) {
    if object != OBJID_WINDOW || child != 0 || hwnd.is_null() {
        return;
    }
    let Some(watch) = ACTIVE.with_borrow(Option::clone) else {
        return;
    };
    let app = from_window(hwnd);
    if let Some(app) = &app {
        watch.opened(app);
    }
    (watch.emit)(OsEvent::Foreground(app));
}

/// A taskbar window was created, possibly without taking the focus.
pub(super) fn window_created(hwnd: HWND) {
    if let (Some(watch), Some(app)) = (ACTIVE.with_borrow(Option::clone), from_window(hwnd)) {
        watch.opened(&app);
    }
}

pub struct Monitor {
    emit: Emit,
    hwnd: HWND,
    hook: HWINEVENTHOOK,
    watched: Option<HashSet<String>>,
}

impl Monitor {
    pub fn new(emit: Emit, native: &Loop) -> Self {
        Self {
            emit,
            hwnd: native.hwnd(),
            hook: ptr::null_mut(),
            watched: None,
        }
    }

    pub fn set(&mut self, on: bool, watch: Vec<String>) {
        let keys: HashSet<String> = watch.into_iter().collect();
        if (!on && self.watched.is_none()) || (on && self.watched.as_ref() == Some(&keys)) {
            return;
        }
        self.stop();
        if !on {
            return;
        }
        self.watched = Some(keys.clone());
        let state = Arc::new(Watch {
            emit: self.emit.clone(),
            keys,
            open: Mutex::default(),
        });
        ACTIVE.set(Some(state.clone()));

        // SAFETY: the callback is a plain function, and `stop` undoes both registrations. The shell
        // hook reports taskbar windows only, unlike EVENT_OBJECT_SHOW, which fires for every tooltip.
        unsafe {
            let flags = WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS;
            let event = EVENT_SYSTEM_FOREGROUND;
            self.hook = SetWinEventHook(
                event,
                event,
                ptr::null_mut(),
                Some(window_event),
                0,
                0,
                flags,
            );
            if !state.keys.is_empty() {
                RegisterShellHookWindow(self.hwnd);
            }
        }
        // Applications that were already open.
        let listed = if state.keys.is_empty() {
            Vec::new()
        } else {
            let apps = open_apps().into_iter();
            apps.filter(|app| state.track(app)).map(|a| a.key).collect()
        };
        (self.emit)(OsEvent::Listed(listed));
        // SAFETY: no arguments. A null window is handled by `from_window`.
        let front = from_window(unsafe { GetForegroundWindow() });
        (self.emit)(OsEvent::Foreground(front));
    }

    fn stop(&mut self) {
        if !self.hook.is_null() {
            // SAFETY: installed by this thread.
            unsafe {
                UnhookWinEvent(self.hook);
                DeregisterShellHookWindow(self.hwnd);
            }
            self.hook = ptr::null_mut();
        }
        ACTIVE.set(None);
        self.watched = None;
    }
}

impl Drop for Monitor {
    fn drop(&mut self) {
        self.stop();
    }
}
