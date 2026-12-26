#![windows_subsystem = "windows"]
//! `--cycle N`: open and close a window N times, then stay in the tray.
//! `--hidden`: hidden webview window. `--none`: tray only. `--visible`: an open window.
use tauri::{WebviewUrl, WebviewWindowBuilder, tray::TrayIconBuilder};
fn main() {
    let mode = std::env::args().nth(1).unwrap_or_default();
    tauri::Builder::default()
        .setup(move |app| {
            TrayIconBuilder::new().icon(app.default_window_icon().unwrap().clone()).build(app)?;
            if mode == "--cycle" {
                let n: u32 = std::env::args().nth(2).and_then(|v| v.parse().ok()).unwrap_or(1);
                let app = app.handle().clone();
                std::thread::spawn(move || for i in 0..n {
                    let w = WebviewWindowBuilder::new(&app, format!("w{i}"), WebviewUrl::default()).build().unwrap();
                    std::thread::sleep(std::time::Duration::from_millis(1500));
                    w.destroy().unwrap();
                    std::thread::sleep(std::time::Duration::from_millis(500));
                });
            } else if mode != "--none" {
                WebviewWindowBuilder::new(app, "main", WebviewUrl::default()).visible(mode == "--visible").build()?;
            }
            Ok(())
        })
        .build(tauri::generate_context!()).unwrap()
        .run(|_, e| if let tauri::RunEvent::ExitRequested { api, .. } = e { api.prevent_exit() });
}
