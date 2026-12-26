//! Who is at the other end of a pipe.

use interprocess::local_socket as ls;
use std::{
    os::windows::io::{AsHandle, AsRawHandle},
    ptr,
};
use windows_sys::Win32::{
    Foundation::{CloseHandle, HANDLE, LocalFree},
    Security::{
        Authorization::{GetSecurityInfo, SE_KERNEL_OBJECT},
        EqualSid, GetTokenInformation, IsWellKnownSid, OWNER_SECURITY_INFORMATION, PSID,
        TOKEN_QUERY, TokenOwner, TokenUser, WinBuiltinAdministratorsSid,
    },
    System::Threading::{GetCurrentProcess, OpenProcessToken},
};

/// Whether the pipe was made by this user, or by an administrator, who could read everything
/// anyway. An engine started with raised rights belongs to the administrators.
pub fn is_trusted(stream: &ls::Stream) -> bool {
    let ls::Stream::NamedPipe(pipe) = stream;
    let handle = pipe.inner().as_handle().as_raw_handle();
    let mut owner: PSID = ptr::null_mut();
    let mut descriptor = ptr::null_mut();
    // SAFETY: the handle is open, unwanted results may be null, and `descriptor`, which `owner`
    // points into, is freed after its last use.
    unsafe {
        let failed = GetSecurityInfo(
            handle,
            SE_KERNEL_OBJECT,
            OWNER_SECURITY_INFORMATION,
            &mut owner,
            ptr::null_mut(),
            ptr::null_mut(),
            ptr::null_mut(),
            &mut descriptor,
        );
        if failed != 0 {
            return false;
        }
        let trusted = !owner.is_null()
            && (IsWellKnownSid(owner, WinBuiltinAdministratorsSid) != 0 || is_me(owner));
        LocalFree(descriptor);
        trusted
    }
}

/// # Safety
/// `sid` has to be valid.
unsafe fn is_me(sid: PSID) -> bool {
    let mut token: HANDLE = ptr::null_mut();
    // Room for the structure and the longest identifier, aligned for both.
    let mut buffer = [0u64; 16];
    let mut length = 0;
    // SAFETY: the buffer is as long as stated, and read only after it was filled.
    unsafe {
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
            return false;
        }
        // The user, and whoever owns what this user makes. Windows allows only the user or the
        // administrators there; Wine uses a group of its own. Both answers start with a pointer.
        let mine = [TokenUser, TokenOwner].into_iter().any(|kind| {
            GetTokenInformation(
                token,
                kind,
                buffer.as_mut_ptr().cast(),
                size_of_val(&buffer) as u32,
                &mut length,
            ) != 0
                && EqualSid(sid, *buffer.as_ptr().cast::<PSID>()) != 0
        });
        CloseHandle(token);
        mine
    }
}
