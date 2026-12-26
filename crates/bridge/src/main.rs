//! `presence-bridge` is started by a browser and connects its extension to the engine.
//!
//! - `presence-bridge --register [browser…]` tells browsers where this program is. Without
//!   names: every browser found (every supported browser on Windows).
//! - `presence-bridge --unregister` removes that again, for all browsers.
//!
//! Options: `--path <file>` registers another copy of this program, which an AppImage needs.
//! `--root <place>` replaces the home folder, or the key `HKCU\Software` on Windows. Tests use it.

mod frame;
mod host;
mod ids;
mod register;
mod watch;

use std::process::ExitCode;

const USAGE: &str = "usage: presence-bridge --register [--path FILE] [--root PLACE] [chrome|chromium|edge|brave|vivaldi|opera|firefox]...
       presence-bridge --unregister [--root PLACE]
Without arguments this program is started by a browser.";

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args == ["--version"] {
        println!("{}", env!("CARGO_PKG_VERSION"));
        return ExitCode::SUCCESS;
    }
    let result = match args.first().map(String::as_str) {
        Some("--register" | "--unregister") => register::command(&args),
        // A running bridge would be in the way of the updater. The extension tries again.
        _ if presence_link::update::is_pending(&presence_link::data_dir()) => {
            Err("an update is being installed".into())
        }
        _ if ids::is_known_caller(&args) => host::run().map_err(|e| e.to_string()),
        _ => Err(USAGE.into()),
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            // Standard output belongs to the browser.
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}
