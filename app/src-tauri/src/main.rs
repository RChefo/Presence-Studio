#![cfg_attr(windows, windows_subsystem = "windows")]
//! The interface. It holds no logic of its own: it draws what the engine reports and passes on
//! what the user asks for. Closing the window ends this process and every WebView process.
//!
//! - `--page <name>` opens a page.
//! - `--engine <arguments>` starts the engine instead (AppImage only holds one entry point).
//! - `--check-updates` looks for an update, tells the engine and ends without a window.
//! - `--version` prints the version.

mod discord;
mod engine;
mod files;
mod gifs;
mod pictures;
mod updates;

use engine::Opened;
use presence_link::{RECONNECT, Writer, data_dir, product};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, State, WebviewUrl, WebviewWindowBuilder, ipc::Channel};

struct Connection {
    /// Taken by the page once it is ready to listen.
    ready: Mutex<Option<engine::Link>>,
    /// `None` while there is no connection.
    writer: Arc<Mutex<Option<Writer>>>,
    /// Where lines go. A page that was loaded again takes over the connection.
    lines: Arc<Mutex<Option<Channel<String>>>>,
    page: Option<String>,
}

/// Connect the page with the engine. Each line from the engine is passed on as it is; an empty
/// one means that the connection ended.
#[tauri::command]
async fn connect(
    state: State<'_, Connection>,
    lines: Channel<String>,
) -> Result<Option<String>, String> {
    // Held until the end, so two calls cannot both open a connection.
    let mut open = state.writer.lock().unwrap();
    *state.lines.lock().unwrap() = Some(lines);
    if open.is_some() {
        return Ok(state.page.clone());
    }
    let waiting = state.ready.lock().unwrap().take();
    let (mut reader, writer) = match waiting {
        Some(link) => link,
        None => match engine::open(None).map_err(|e| e.to_string())? {
            Opened::Ready(link) => link,
            Opened::Other => return Err("another window is open".into()),
        },
    };
    *open = Some(writer);
    let (writer, lines) = (state.writer.clone(), state.lines.clone());
    std::thread::spawn(move || {
        let pass_on = |line| {
            if let Some(page) = &*lines.lock().unwrap() {
                // Fails while no page is there. The next one asks for everything again.
                let _ = page.send(line);
            }
        };
        while let Ok(Some(line)) = reader.line() {
            if line == RECONNECT {
                break;
            }
            if let Ok(line) = String::from_utf8(line) {
                pass_on(line);
            }
        }
        // Close before the page connects again, so the engine sees this one leave.
        drop(reader);
        *writer.lock().unwrap() = None;
        pass_on(String::new());
    });
    Ok(state.page.clone())
}

#[tauri::command]
async fn send(state: State<'_, Connection>, line: String) -> Result<(), String> {
    let mut writer = state.writer.lock().unwrap();
    let writer = writer.as_mut().ok_or("not connected")?;
    writer
        .raw(format!("{line}\n").as_bytes())
        .map_err(|e| e.to_string())
}

/// Open a web page in the user's browser.
#[tauri::command]
fn open_link(url: String) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("only web addresses can be opened".into());
    }
    tauri_plugin_opener::open_url(url, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_data_folder() -> Result<(), String> {
    tauri_plugin_opener::open_path(data_dir(), None::<&str>).map_err(|e| e.to_string())
}

/// WebView2 doesn't notice that its window is minimised, so the page would go on drawing for nobody.
/// Once it is told, the page is hidden like a tab in the background, and its clocks stop.
#[cfg(windows)]
fn rest_while_minimised(window: &tauri::WebviewWindow) {
    let view = window.clone();
    let resting = std::sync::atomic::AtomicBool::new(false);
    window.on_window_event(move |event| {
        if !matches!(event, tauri::WindowEvent::Resized(_)) {
            return;
        }
        let rest = view.is_minimized().unwrap_or(false);
        if resting.swap(rest, std::sync::atomic::Ordering::Relaxed) != rest {
            let _ = view.with_webview(move |w| {
                // SAFETY: the controller belongs to this window, and Tauri runs this on its thread.
                let _ = unsafe { w.controller().SetIsVisible(!rest) };
            });
        }
    });
}

fn window(app: &AppHandle) -> tauri::Result<()> {
    presence_link::finish_forgetting(&data_dir());
    let b = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
        .title(product::NAME)
        .inner_size(1080.0, 720.0)
        .min_inner_size(760.0, 520.0)
        .center()
        // The page shows the window after its first paint, so there is no white flash.
        .visible(false)
        // Pictures are dropped on the page, which has to see them itself.
        .disable_drag_drop_handler()
        .data_directory(presence_link::window_data(&data_dir()));
    #[cfg(windows)]
    let b = b.decorations(false).shadow(true);
    #[cfg(target_os = "macos")]
    let b = b
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true);
    let window = b.build()?;
    #[cfg(windows)]
    rest_while_minimised(&window);
    // A page that cannot start must not leave a program without a window behind.
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(5));
        if !window.is_visible().unwrap_or(true) {
            let _ = window.show();
        }
    });
    Ok(())
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    #[cfg(unix)]
    if args.first().is_some_and(|a| a == engine::ENGINE_FLAG) {
        eprintln!("{}", engine::become_engine(&args[1..]));
        std::process::exit(1);
    }
    if args == ["--version"] {
        println!("{}", env!("CARGO_PKG_VERSION"));
        return;
    }
    if args == ["--check-updates"] {
        return updates::check_quietly();
    }
    if cfg!(windows) && presence_link::update::must_wait(&data_dir(), true) {
        return;
    }
    let page = args
        .iter()
        .position(|a| a == "--page")
        .and_then(|i| args.get(i + 1))
        .cloned();

    let ready = match engine::open(page.as_deref()) {
        Ok(Opened::Other) => return,
        Ok(Opened::Ready(link)) => Some(link),
        // The page explains it and offers to try again.
        Err(_) => None,
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Connection {
            ready: Mutex::new(ready),
            writer: Arc::default(),
            lines: Arc::default(),
            page,
        })
        .invoke_handler(tauri::generate_handler![
            connect,
            send,
            open_link,
            open_data_folder,
            discord::discord_app,
            files::save_file,
            pictures::pictures,
            pictures::pictures_host,
            pictures::picture_gif,
            pictures::picture_keep,
            pictures::picture_file,
            pictures::pictures_tidy,
            pictures::picture_again,
            pictures::picture_cancel,
            pictures::picture_remove,
            files::open_file,
            files::pick_program,
            files::program_icon,
            files::program_name,
            updates::updates_supported,
            updates::check_update,
            updates::install_update,
            updates::cancel_update,
        ])
        .setup(|app| Ok(window(app.handle())?))
        .run(tauri::generate_context!())
        .expect("start the interface");
}
