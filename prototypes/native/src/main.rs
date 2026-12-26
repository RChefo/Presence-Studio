#![windows_subsystem = "windows"]
//! Smallest useful background process: a message-only window, a tray icon and a blocking loop.
use std::{mem, ptr};
use windows_sys::Win32::{
    Foundation::*, System::LibraryLoader::GetModuleHandleW,
    UI::{Shell::*, WindowsAndMessaging::*},
};
fn wide(s: &str) -> Vec<u16> { s.encode_utf16().chain(Some(0)).collect() }
unsafe extern "system" fn wndproc(h: HWND, m: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    if m == WM_DESTROY { unsafe { PostQuitMessage(0) }; return 0; }
    unsafe { DefWindowProcW(h, m, w, l) }
}
fn main() {
    unsafe {
        let inst = GetModuleHandleW(ptr::null());
        let class = wide("ps-proto-native");
        let wc = WNDCLASSW { lpfnWndProc: Some(wndproc), hInstance: inst, lpszClassName: class.as_ptr(), ..mem::zeroed() };
        RegisterClassW(&wc);
        let hwnd = CreateWindowExW(0, class.as_ptr(), class.as_ptr(), 0, 0, 0, 0, 0, ptr::null_mut(), ptr::null_mut(), inst, ptr::null());
        let mut nid: NOTIFYICONDATAW = mem::zeroed();
        nid.cbSize = mem::size_of::<NOTIFYICONDATAW>() as u32;
        nid.hWnd = hwnd; nid.uID = 1; nid.uFlags = NIF_ICON | NIF_MESSAGE; nid.uCallbackMessage = WM_APP;
        nid.hIcon = LoadIconW(ptr::null_mut(), IDI_APPLICATION);
        Shell_NotifyIconW(NIM_ADD, &nid);
        let mut msg: MSG = mem::zeroed();
        while GetMessageW(&mut msg, ptr::null_mut(), 0, 0) > 0 { TranslateMessage(&msg); DispatchMessageW(&msg); }
        Shell_NotifyIconW(NIM_DELETE, &nid);
    }
}
