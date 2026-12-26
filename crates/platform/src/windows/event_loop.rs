use crate::shell::{Emit, OsEvent};
use std::{io, mem, ptr, sync::Arc, time::Duration};
use windows_sys::Win32::{
    Foundation::*,
    System::{LibraryLoader::GetModuleHandleW, RemoteDesktop::*},
    UI::WindowsAndMessaging::*,
};

const WM_WAKE: u32 = WM_APP + 1;
const WTS_SESSION_LOCK: usize = 7;
const WTS_SESSION_UNLOCK: usize = 8;

struct State {
    emit: Emit,
    /// Number Windows assigned to the shell hook message.
    shell_hook: u32,
}

/// A hidden top-level window. Message-only windows do not receive power, clock or sign-out
/// broadcasts.
pub struct Loop {
    hwnd: HWND,
    _state: Box<State>,
}

#[derive(Clone)]
pub struct LoopWaker(Arc<isize>);

impl LoopWaker {
    pub fn wake(&self) {
        // SAFETY: posting to a destroyed window fails harmlessly.
        unsafe { PostMessageW(*self.0 as HWND, WM_WAKE, 0, 0) };
    }
}

unsafe extern "system" fn wndproc(hwnd: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    // SAFETY: the pointer is set right after creation to a box that outlives the window.
    let state = unsafe { (GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *const State).as_ref() };
    if let Some(state) = state {
        match msg {
            m if m == state.shell_hook => {
                if w as u32 == HSHELL_WINDOWCREATED {
                    super::monitor::window_created(l as HWND);
                }
                return 0;
            }
            WM_POWERBROADCAST if w as u32 == PBT_APMRESUMEAUTOMATIC => {
                (state.emit)(OsEvent::Resumed)
            }
            WM_TIMECHANGE => (state.emit)(OsEvent::Resumed),
            WM_WTSSESSION_CHANGE if w == WTS_SESSION_LOCK => (state.emit)(OsEvent::Locked(true)),
            WM_WTSSESSION_CHANGE if w == WTS_SESSION_UNLOCK => (state.emit)(OsEvent::Locked(false)),
            // The installer and Windows both use this to ask for a clean exit.
            WM_CLOSE => {
                (state.emit)(OsEvent::Ending);
                return 0;
            }
            WM_ENDSESSION if w != 0 => {
                (state.emit)(OsEvent::Ending);
                // Windows ends the process as soon as this returns.
                crate::wait_until_finished(Duration::from_secs(3));
                return 0;
            }
            _ => {}
        }
    }
    // SAFETY: forwards the original arguments.
    unsafe { DefWindowProcW(hwnd, msg, w, l) }
}

/// Only changes are announced, so the first state has to be asked for.
fn is_locked() -> bool {
    let (mut info, mut bytes) = (ptr::null_mut::<u16>(), 0);
    // SAFETY: Windows allocates `info`, which is read only as far as `bytes` reaches, then freed.
    unsafe {
        let ok = WTSQuerySessionInformationW(
            WTS_CURRENT_SERVER_HANDLE,
            WTS_CURRENT_SESSION,
            WTSSessionInfoEx,
            &mut info,
            &mut bytes,
        );
        if ok == 0 || info.is_null() {
            return false;
        }
        let info_ex = info.cast::<WTSINFOEXW>();
        let locked = bytes as usize >= mem::size_of::<WTSINFOEXW>()
            && (*info_ex).Level == 1
            && (*info_ex).Data.WTSInfoExLevel1.SessionFlags == WTS_SESSIONSTATE_LOCK as i32;
        WTSFreeMemory(info.cast());
        locked
    }
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}

impl Loop {
    pub fn new(emit: Emit) -> io::Result<Self> {
        // SAFETY: the name is null terminated.
        let shell_hook = unsafe { RegisterWindowMessageW(wide("SHELLHOOK").as_ptr()) };
        let state = Box::new(State { emit, shell_hook });
        let class = wide("PresenceStudioEngine");
        // SAFETY: all pointers refer to live, null-terminated locals. `state` is owned by the
        // returned value and dropped after the window.
        unsafe {
            let instance = GetModuleHandleW(ptr::null());
            let wc = WNDCLASSW {
                lpfnWndProc: Some(wndproc),
                hInstance: instance,
                lpszClassName: class.as_ptr(),
                ..mem::zeroed()
            };
            RegisterClassW(&wc);
            let hwnd = CreateWindowExW(
                WS_EX_TOOLWINDOW,
                class.as_ptr(),
                wide("Presence Studio").as_ptr(),
                WS_POPUP,
                0,
                0,
                0,
                0,
                ptr::null_mut(),
                ptr::null_mut(),
                instance,
                ptr::null(),
            );
            if hwnd.is_null() {
                return Err(io::Error::last_os_error());
            }
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, &*state as *const State as isize);
            WTSRegisterSessionNotification(hwnd, NOTIFY_FOR_THIS_SESSION);
            if is_locked() {
                (state.emit)(OsEvent::Locked(true));
            }
            Ok(Self {
                hwnd,
                _state: state,
            })
        }
    }

    pub(super) fn hwnd(&self) -> HWND {
        self.hwnd
    }

    pub fn waker(&self) -> LoopWaker {
        LoopWaker(Arc::new(self.hwnd as isize))
    }

    /// Dispatch messages until `turn` returns true. `turn` runs once at the start and after
    /// every wake-up.
    pub fn run(&mut self, mut turn: impl FnMut() -> bool) {
        if turn() {
            return;
        }
        // SAFETY: a standard message loop on the thread that created the window.
        unsafe {
            let mut msg: MSG = mem::zeroed();
            while GetMessageW(&mut msg, ptr::null_mut(), 0, 0) > 0 {
                if msg.message == WM_WAKE && msg.hwnd == self.hwnd {
                    if turn() {
                        return;
                    }
                    continue;
                }
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
    }
}

impl Drop for Loop {
    fn drop(&mut self) {
        // SAFETY: created by this value on this thread.
        unsafe {
            WTSUnRegisterSessionNotification(self.hwnd);
            DestroyWindow(self.hwnd);
        }
    }
}
