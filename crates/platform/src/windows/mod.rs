#[cfg(feature = "engine")]
mod event_loop;
#[cfg(feature = "engine")]
mod media;
#[cfg(feature = "engine")]
mod monitor;

#[cfg(feature = "engine")]
pub use crate::hotkeys::Shortcuts;
#[cfg(feature = "engine")]
pub use event_loop::{Loop, LoopWaker};
#[cfg(feature = "engine")]
pub use media::Media;
#[cfg(feature = "engine")]
pub use monitor::Monitor;

use crate::AppWindow;
use presence_core::Now;
use std::{mem, path::Path, ptr};
use windows_sys::{
    Win32::{
        Foundation::*,
        System::{SystemInformation::*, Threading::*, Time::*},
        UI::{Input::KeyboardAndMouse::*, WindowsAndMessaging::*},
    },
    core::BOOL,
};

/// 100 ns intervals between 1601 and 1970.
const EPOCH_1601: i64 = 116_444_736_000_000_000;

/// Everything works in every Windows session.
#[cfg(feature = "engine")]
pub fn capabilities() -> presence_core::api::Capabilities {
    presence_core::api::Capabilities {
        foreground: true,
        launches: true,
        idle: true,
        lock: true,
        media: true,
        shortcuts: true,
        tray: true,
    }
}

pub fn now() -> Now {
    // SAFETY: every pointer refers to a live local, and the structures are plain data. A null
    // time zone means the current one.
    unsafe {
        let (mut file, mut utc, mut local): (FILETIME, SYSTEMTIME, SYSTEMTIME) = mem::zeroed();
        GetSystemTimePreciseAsFileTime(&mut file);
        FileTimeToSystemTime(&file, &mut utc);
        SystemTimeToTzSpecificLocalTime(ptr::null(), &utc, &mut local);
        let ticks = (i64::from(file.dwHighDateTime) << 32) | i64::from(file.dwLowDateTime);
        Now {
            unix_ms: (ticks - EPOCH_1601) / 10_000,
            minute: local.wHour * 60 + local.wMinute,
            ms_in_minute: u32::from(local.wSecond) * 1000 + u32::from(local.wMilliseconds),
            // Windows counts from Sunday.
            weekday: ((local.wDayOfWeek + 6) % 7) as u8,
            year: i32::from(local.wYear),
            month: local.wMonth as u8,
            day: local.wDay as u8,
        }
    }
}

/// Unix time of the last keyboard or mouse input. Reads a counter, not the input itself.
pub fn last_input_ms(now: &Now) -> i64 {
    let mut info = LASTINPUTINFO {
        cbSize: mem::size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };
    // SAFETY: `info` is valid and carries its size. Tick counts wrap together after 49 days.
    let idle = unsafe {
        if GetLastInputInfo(&mut info) == 0 {
            return now.unix_ms;
        }
        GetTickCount().wrapping_sub(info.dwTime)
    };
    now.unix_ms - i64::from(idle)
}

fn pid_of(hwnd: HWND) -> u32 {
    let mut pid = 0;
    // SAFETY: an invalid window leaves `pid` at zero.
    unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
    pid
}

fn exe_path(pid: u32) -> Option<String> {
    // SAFETY: the handle is checked and closed, and the buffer length is passed with it.
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() {
            return None;
        }
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        let ok =
            QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, buf.as_mut_ptr(), &mut len);
        CloseHandle(process);
        (ok != 0).then(|| String::from_utf16_lossy(&buf[..len as usize]))
    }
}

fn from_pid(pid: u32) -> Option<AppWindow> {
    let path = exe_path(pid).filter(|_| pid != 0)?;
    let key = Path::new(&path)
        .file_name()?
        .to_string_lossy()
        .to_lowercase();
    Some(AppWindow { key, path, pid })
}

/// The application behind a window. Store applications are hosted by a frame window that belongs
/// to another process, so for those the hosted child is used.
fn from_window(hwnd: HWND) -> Option<AppWindow> {
    let app = from_pid(pid_of(hwnd))?;
    if app.key != "applicationframehost.exe" {
        return Some(app);
    }
    struct Search {
        host: u32,
        found: u32,
    }
    unsafe extern "system" fn child(hwnd: HWND, search: LPARAM) -> BOOL {
        // SAFETY: `search` is the address of the local below, which outlives the enumeration.
        let s = unsafe { &mut *(search as *mut Search) };
        let pid = pid_of(hwnd);
        if pid != 0 && pid != s.host {
            s.found = pid;
        }
        (s.found == 0).into()
    }
    let mut search = Search {
        host: app.pid,
        found: 0,
    };
    // SAFETY: the callback only runs during this call.
    unsafe { EnumChildWindows(hwnd, Some(child), &mut search as *mut Search as LPARAM) };
    from_pid(search.found)
}

/// Whether a window would appear in the taskbar.
fn is_app_window(hwnd: HWND) -> bool {
    // SAFETY: these calls accept any handle and fail harmlessly for invalid ones.
    unsafe {
        let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
        IsWindowVisible(hwnd) != 0
            && style & WS_EX_TOOLWINDOW == 0
            && (GetWindow(hwnd, GW_OWNER).is_null() || style & WS_EX_APPWINDOW != 0)
            && GetWindowTextLengthW(hwnd) > 0
    }
}

/// Applications with a window right now. One pass over the top-level windows, on request only.
pub fn open_apps() -> Vec<AppWindow> {
    unsafe extern "system" fn each(hwnd: HWND, out: LPARAM) -> BOOL {
        // SAFETY: `out` is the address of the vector below, which outlives the enumeration.
        let out = unsafe { &mut *(out as *mut Vec<AppWindow>) };
        if is_app_window(hwnd) && !out.iter().any(|a| a.pid == pid_of(hwnd)) {
            out.extend(from_window(hwnd));
        }
        1
    }
    let mut out: Vec<AppWindow> = Vec::new();
    // SAFETY: the callback only runs during this call.
    unsafe { EnumWindows(Some(each), &mut out as *mut _ as LPARAM) };
    out
}
