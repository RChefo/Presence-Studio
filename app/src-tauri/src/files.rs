//! Files the user picks, and icons of applications.

use base64::Engine as _;
use std::{fs, io::Read};
use tauri::{AppHandle, async_runtime::spawn_blocking};
use tauri_plugin_dialog::DialogExt;

/// Larger files are never one of ours.
const MAX_FILE: u64 = 32 * 1024 * 1024;

/// Ask where to save, then write. Returns `false` if the user cancelled.
#[tauri::command]
pub async fn save_file(
    app: AppHandle,
    title: String,
    name: String,
    contents: String,
) -> Result<bool, String> {
    let work = move || {
        let picked = app
            .dialog()
            .file()
            .set_title(title)
            .set_file_name(name)
            .add_filter("JSON", &["json"])
            .blocking_save_file();
        let Some(path) = picked else { return Ok(false) };
        fs::write(path.into_path().map_err(|e| e.to_string())?, contents)
            .map(|()| true)
            .map_err(|e| e.to_string())
    };
    spawn_blocking(work).await.map_err(|e| e.to_string())?
}

/// Ask for a file and return its text. `None` if the user cancelled.
#[tauri::command]
pub async fn open_file(app: AppHandle, title: String) -> Result<Option<String>, String> {
    let work = move || {
        let Some(path) = app
            .dialog()
            .file()
            .set_title(title)
            .add_filter("JSON", &["json"])
            .blocking_pick_file()
        else {
            return Ok(None);
        };
        let file = fs::File::open(path.into_path().map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
        let mut text = String::new();
        let read = file
            .take(MAX_FILE + 1)
            .read_to_string(&mut text)
            .map_err(|e| e.to_string())?;
        if read as u64 > MAX_FILE {
            Err("the file is too large".into())
        } else {
            Ok(Some(text))
        }
    };
    spawn_blocking(work).await.map_err(|e| e.to_string())?
}

/// Let the user pick a program for detection. Returns its path.
#[tauri::command]
pub async fn pick_program(app: AppHandle, title: String) -> Result<Option<String>, String> {
    let work = move || {
        let mut d = app.dialog().file().set_title(title);
        if cfg!(windows) {
            d = d.add_filter("Programs", &["exe"]);
        }
        d.blocking_pick_file()
            .and_then(|p| p.into_path().ok())
            .map(|p| p.to_string_lossy().into_owned())
    };
    spawn_blocking(work).await.map_err(|e| e.to_string())
}

/// Icon of a program as a PNG data address. Lives here because shell icon calls load other
/// vendors' extensions into the process, which has no place in the engine.
#[tauri::command]
pub async fn program_icon(path: String) -> Option<String> {
    if path.is_empty() {
        return None;
    }
    let work = move || {
        let icon = file_icon_provider::get_file_icon(&path, 48).ok()?;
        let mut bytes = Vec::new();
        let mut e = png::Encoder::new(&mut bytes, icon.width, icon.height);
        e.set_color(png::ColorType::Rgba);
        e.set_depth(png::BitDepth::Eight);
        e.write_header().ok()?.write_image_data(&icon.pixels).ok()?;
        Some(format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(bytes)
        ))
    };
    spawn_blocking(work).await.ok().flatten()
}

/// Name of a program as its maker wrote it, such as "Windows Terminal" for `WindowsTerminal.exe`.
#[tauri::command]
pub async fn program_name(path: String) -> Option<String> {
    spawn_blocking(move || name_of(&path))
        .await
        .ok()
        .flatten()
        .map(|n| n.trim().chars().take(64).collect::<String>())
        .filter(|n| !n.is_empty())
}

#[cfg(windows)]
fn name_of(path: &str) -> Option<String> {
    use std::{ffi::c_void, ptr::null_mut};
    use windows_sys::Win32::Storage::FileSystem::{
        GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW,
    };
    let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let file = wide(path);
    // SAFETY: `file` ends with a zero and lives through both calls. `data` has the size that was
    // asked for.
    let data = unsafe {
        let size = GetFileVersionInfoSizeW(file.as_ptr(), null_mut());
        // Version resources are a few kilobytes.
        if size == 0 || size > 1 << 20 {
            return None;
        }
        // In u32, because the values inside are aligned to four bytes.
        let mut data = vec![0u32; size.div_ceil(4) as usize];
        if GetFileVersionInfoW(file.as_ptr(), 0, size, data.as_mut_ptr().cast()) == 0 {
            return None;
        }
        data
    };
    /// Returns a list of 16-bit values inside `data`.
    fn query<'a>(data: &'a [u32], key: &[u16]) -> Option<&'a [u16]> {
        let (mut at, mut len) = (null_mut::<c_void>(), 0u32);
        // SAFETY: `data` was filled by the system and `key` ends with a zero.
        let ok = unsafe { VerQueryValueW(data.as_ptr().cast(), key.as_ptr(), &mut at, &mut len) };
        let (start, end) = (data.as_ptr() as usize, std::mem::size_of_val(data));
        let offset = (at as usize).checked_sub(start)?;
        if ok == 0 || !offset.is_multiple_of(2) || offset >= end {
            return None;
        }
        // The unit of `len` depends on the entry, so stay inside the data in any case.
        let len = (len as usize).min((end - offset) / 2);
        // SAFETY: the range was checked to lie inside `data`, which outlives the result.
        Some(unsafe { std::slice::from_raw_parts(at.cast::<u16>(), len) })
    }
    let language = query(&data, &wide(r"\VarFileInfo\Translation"))
        .and_then(|t| Some(format!("{:04x}{:04x}", t.first()?, t.get(1)?)))
        .unwrap_or_else(|| "040904b0".into());
    let text = query(
        &data,
        &wide(&format!(r"\StringFileInfo\{language}\FileDescription")),
    )?;
    let end = text.iter().position(|c| *c == 0).unwrap_or(text.len());
    Some(String::from_utf16_lossy(&text[..end]))
}

#[cfg(not(windows))]
fn name_of(path: &str) -> Option<String> {
    let name = std::path::Path::new(path).file_name()?.to_str()?;
    name.strip_suffix(".app").map(str::to_owned)
}

#[cfg(test)]
mod tests {

    #[cfg(windows)]
    #[test]
    fn reads_the_name_a_program_gives_itself() {
        let windows = std::env::var("SystemRoot").unwrap();
        // The name is translated, so only check that there is one.
        let name = super::name_of(&format!(r"{windows}\explorer.exe")).unwrap();
        assert!(name.len() > 3 && !name.contains('\0'), "{name}");
        assert_eq!(super::name_of(r"C:\no\such\file.exe"), None);
        assert_eq!(super::name_of(&format!(r"{windows}\win.ini")), None);
    }
}
