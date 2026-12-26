//! Updates. Packages are only installed if they carry a valid signature of the project's key,
//! which official builds get at build time. Feed and packages are files of GitHub releases.

use presence_link::{data_dir, update};
use semver::Version;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    process::Command,
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};
use tauri::{AppHandle, Manager, Url, ipc::Channel, utils::config::BundleType};
use tauri_plugin_updater::{Update, UpdaterExt};

/// Where official builds look for updates, with `{channel}` replaced by `stable` or `beta`.
const FEED: Option<&str> = option_env!("PRESENCE_STUDIO_UPDATE_FEED");
/// Public half of the signing key.
const KEY: Option<&str> = option_env!("PRESENCE_STUDIO_UPDATE_KEY");
const CURRENT: &str = env!("CARGO_PKG_VERSION");

const MAX_FEED: usize = 1 << 20;
const MAX_PACKAGE: u64 = 1 << 30;
const TOO_LONG: &str = "the package is too long";
/// The notes stay in the engine's memory and are part of every state it sends.
const MAX_NOTES: usize = 8000;
/// How often a download that stops is taken up again before it counts as failed.
const DOWNLOAD_TRIES: u32 = 5;

static CANCELLED: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase", tag = "type")]
pub enum Progress {
    Downloading { received: u64, total: Option<u64> },
    Installing,
}

/// The parts of the feed that are needed to say that there is something new.
#[derive(Deserialize)]
struct Feed {
    version: Version,
    #[serde(default)]
    notes: Option<String>,
    #[serde(default)]
    pub_date: Option<String>,
    #[serde(default)]
    platforms: HashMap<String, Value>,
}

/// Builds from source have no feed, and the installer cannot update a portable copy.
fn supported() -> bool {
    FEED.is_some() && KEY.is_some() && presence_link::portable_dir().is_none() && is_ours()
}

/// Whether the installed copy came from one of our packages, so that the next one fits.
fn is_ours() -> bool {
    if cfg!(not(target_os = "linux")) {
        return true;
    }
    let knows = |program: &str, args: &[&str]| {
        Command::new(program)
            .args(args)
            .arg(presence_link::product::SLUG)
            .output()
            .is_ok_and(|o| o.status.success())
    };
    match tauri::utils::platform::bundle_type() {
        Some(BundleType::Deb) => knows("dpkg-query", &["-W"]),
        Some(BundleType::Rpm) => knows("rpm", &["-q"]),
        _ => std::env::var_os("APPIMAGE").is_some(),
    }
}

/// Names of the package for this copy in the feed, best first.
fn packages() -> [String; 2] {
    let os = if cfg!(target_os = "macos") {
        "darwin"
    } else {
        std::env::consts::OS
    };
    let base = format!("{os}-{}", std::env::consts::ARCH);
    let kind = match tauri::utils::platform::bundle_type() {
        Some(BundleType::Deb) => "deb",
        Some(BundleType::Rpm) => "rpm",
        Some(BundleType::AppImage) => "appimage",
        Some(BundleType::Nsis) => "nsis",
        _ => "app",
    };
    [format!("{base}-{kind}"), base]
}

fn feed(channel: &str) -> Result<Url, String> {
    let channel = if channel == "beta" { "beta" } else { "stable" };
    let feed = FEED.ok_or("unsupported")?.replace("{channel}", channel);
    feed.parse().map_err(|_| "bad feed address".into())
}

fn client() -> Result<reqwest::Client, String> {
    crate::discord::use_ring();
    reqwest::Client::builder()
        .user_agent("PresenceStudio-Updater")
        // Tests use a server on this computer, and only a debug build lets them.
        .https_only(!cfg!(debug_assertions))
        .connect_timeout(Duration::from_secs(15))
        // Between two parts of the answer, so that a dead connection ends and a slow one does not.
        .read_timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())
}

/// What the interface and the tray say about a feed, or `None` if there is nothing newer for
/// this copy.
fn newer(feed: Feed, current: &Version, packages: &[String]) -> Option<Value> {
    (feed.version > *current && packages.iter().any(|p| feed.platforms.contains_key(p))).then(
        || {
            let notes: String = feed.notes.unwrap_or_default();
            json!({
                "version": feed.version.to_string(),
                "notes": notes.chars().take(MAX_NOTES).collect::<String>(),
                "date": feed.pub_date.and_then(|d| Some(d.get(..10)?.to_owned())),
            })
        },
    )
}

async fn look(channel: &str) -> Result<Option<Value>, String> {
    let request = client()?.get(feed(channel)?);
    let request = request.timeout(Duration::from_secs(30));
    let mut answer = request.send().await.map_err(|e| e.to_string())?;
    if !answer.status().is_success() {
        return Err(answer.status().to_string());
    }
    let mut body = Vec::new();
    while let Some(part) = answer.chunk().await.map_err(|e| e.to_string())? {
        body.extend_from_slice(&part);
        if body.len() > MAX_FEED {
            return Err("the feed is too long".into());
        }
    }
    let feed: Feed = serde_json::from_slice(&body).map_err(|e| e.to_string())?;
    let current = CURRENT.parse().expect("the app's version");
    Ok(newer(feed, &current, &packages()))
}

/// Look for an update and tell the engine, which tells the window and the tray.
async fn look_and_tell() -> Result<bool, String> {
    if !supported() {
        return Err("unsupported".into());
    }
    let tell =
        |method: &str, params| crate::engine::tell(method, params).map_err(|e| e.to_string());
    let all = tell("load", Value::Null)?;
    let channel = all["settings"]["updates"]["channel"].as_str();
    let update = look(channel.unwrap_or("stable")).await?;
    let found = update.is_some();
    tell("updateFound", json!({ "update": update }))?;
    Ok(found)
}

/// The check in the background, started by the engine. Neither a window nor its libraries start.
pub fn check_quietly() {
    let _ = tauri::async_runtime::block_on(look_and_tell());
}

#[tauri::command]
pub async fn updates_supported() -> bool {
    supported()
}

#[tauri::command]
pub async fn check_update() -> Result<bool, String> {
    look_and_tell().await
}

#[tauri::command]
pub fn cancel_update() {
    CANCELLED.store(true, Ordering::Relaxed);
}

/// The package for this copy, as the updater library describes it. It also checks the signature.
async fn find(app: &AppHandle) -> Result<Option<Update>, String> {
    if !supported() {
        return Err("unsupported".into());
    }
    let all = crate::engine::tell("load", Value::Null).map_err(|e| e.to_string())?;
    let channel = all["settings"]["updates"]["channel"].as_str();
    app.updater_builder()
        .pubkey(KEY.unwrap_or_default())
        .endpoints(vec![feed(channel.unwrap_or("stable"))?])
        .map_err(|e| e.to_string())?
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())
}

/// Download into memory. A connection that breaks is taken up where it ended. `None` if the user
/// cancelled.
async fn download(
    url: Url,
    progress: impl Fn(u64, Option<u64>),
) -> Result<Option<Vec<u8>>, String> {
    let client = client()?;
    let mut bytes = Vec::new();
    let mut total = None;
    let mut tries = 0;
    loop {
        let before = bytes.len();
        let error = match part(&client, &url, &mut bytes, &mut total, &progress).await {
            Ok(true) => return Ok(Some(bytes)),
            Ok(false) => return Ok(None),
            Err(e) => e,
        };
        // Only tries that bring nothing count.
        tries = if bytes.len() > before { 1 } else { tries + 1 };
        if tries >= DOWNLOAD_TRIES || error == TOO_LONG {
            return Err(error);
        }
        for _ in 0..tries * 10 {
            if CANCELLED.load(Ordering::Relaxed) {
                return Ok(None);
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    }
}

/// One connection. `true` when everything is there, `false` when the user cancelled.
async fn part(
    client: &reqwest::Client,
    url: &Url,
    bytes: &mut Vec<u8>,
    total: &mut Option<u64>,
    progress: &impl Fn(u64, Option<u64>),
) -> Result<bool, String> {
    let mut request = client.get(url.clone());
    if !bytes.is_empty() {
        request = request.header("range", format!("bytes={}-", bytes.len()));
    }
    let mut answer = request.send().await.map_err(|e| e.to_string())?;
    if !answer.status().is_success() {
        return Err(answer.status().to_string());
    }
    if answer.status().as_u16() != 206 {
        // The server starts from the beginning.
        bytes.clear();
    }
    *total = answer.content_length().map(|n| n + bytes.len() as u64);
    loop {
        if CANCELLED.load(Ordering::Relaxed) {
            return Ok(false);
        }
        let Some(chunk) = answer.chunk().await.map_err(|e| e.to_string())? else {
            break;
        };
        bytes.extend_from_slice(&chunk);
        if bytes.len() as u64 > MAX_PACKAGE {
            return Err(TOO_LONG.into());
        }
        progress(bytes.len() as u64, *total);
    }
    match *total {
        Some(n) if n != bytes.len() as u64 => Err("the connection ended early".into()),
        _ => Ok(true),
    }
}

/// Download, verify and install. `false` if the user cancelled. Otherwise it only comes back
/// after a failure, with everything as it was.
#[tauri::command]
pub async fn install_update(app: AppHandle, progress: Channel<Progress>) -> Result<bool, String> {
    CANCELLED.store(false, Ordering::Relaxed);
    let update = find(&app).await?.ok_or("no update")?;
    let report = |received, total| drop(progress.send(Progress::Downloading { received, total }));
    let Some(bytes) = download(update.download_url.clone(), report).await? else {
        return Ok(false);
    };
    update.verify(&bytes).map_err(|e| e.to_string())?;
    let _ = progress.send(Progress::Installing);
    // The engine says goodbye to its windows, and the page would close this one too early. So the
    // page hears nothing from here on.
    let connection = app.state::<crate::Connection>();
    let page = connection.lines.lock().unwrap().take();
    match tauri::async_runtime::spawn_blocking(move || replace(&update, &bytes)).await {
        Ok(Ok(())) => {}
        Ok(Err(e)) => {
            // It has missed what was said meanwhile, so it connects again and asks for everything.
            if let Some(page) = page {
                let _ = page.send(String::new());
            }
            return Err(e);
        }
        Err(e) => return Err(e.to_string()),
    }
    presence_link::hand_over_focus();
    if cfg!(windows) {
        app.exit(0);
        return Ok(true);
    }
    app.restart()
}

/// Hand over to the updater, which replaces this program and opens it again.
#[cfg(windows)]
fn replace(new: &Update, bytes: &[u8]) -> Result<(), String> {
    let data = data_dir();
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let folder = exe.parent().ok_or("no folder")?.to_owned();
    let prepare = || -> std::io::Result<()> {
        update::clean(&data);
        std::fs::create_dir_all(update::dir(&data))?;
        // An engine that has just started would clean up here.
        let _held = update::lock(&data)?;
        update::write_safely(&update::package(&data), bytes)?;
        let engine = std::fs::read(folder.join("presence-engine.exe"))?;
        update::write_safely(&update::updater(&data), &engine)?;
        update::Plan {
            from: CURRENT.into(),
            to: new.version.clone(),
            folder: folder.clone(),
            ..update::Plan::default()
        }
        .write(&data)
    };
    prepare().map_err(|e| e.to_string())?;
    // Starts the updater, because there is a plan and nobody works on it.
    if update::must_wait(&data, true) {
        Ok(())
    } else {
        Err("the updater did not start".into())
    }
}

/// Here running programs can be replaced. The engine goes on until the new one is in place.
#[cfg(not(windows))]
fn replace(new: &Update, bytes: &[u8]) -> Result<(), String> {
    let data = data_dir();
    let image = std::env::var_os("APPIMAGE").map(std::path::PathBuf::from);
    std::fs::create_dir_all(update::dir(&data)).map_err(|e| e.to_string())?;
    // Keeps the new engine from cleaning up here while it is not known whether it works.
    let _held = update::lock(&data).map_err(|e| e.to_string())?;
    let done = match &image {
        Some(image) => replace_image(image, &update::dir(&data), &new.version, bytes),
        None => new
            .install(bytes)
            .map_err(|e| e.to_string())
            .and_then(|()| crate::engine::change_to(&new.version)),
    };
    let _ = std::fs::remove_dir_all(update::dir(&data));
    done
}

/// An AppImage is one file. Its place holds the old or the new one at any time, complete.
#[cfg(not(windows))]
fn replace_image(
    image: &std::path::Path,
    folder: &std::path::Path,
    version: &str,
    bytes: &[u8],
) -> Result<(), String> {
    let permissions = std::fs::metadata(image)
        .map_err(|e| e.to_string())?
        .permissions();
    let put = |bytes: &[u8], is_new: bool| -> std::io::Result<()> {
        // Beside the old one, because only then a rename is one step.
        let near = image.with_extension("update");
        let put = update::write_safely(&near, bytes)
            .and_then(|()| std::fs::set_permissions(&near, permissions.clone()))
            .and_then(|()| {
                if is_new && update::version_of(&mut std::process::Command::new(&near)).is_none() {
                    return Err(std::io::Error::other("the new version does not start"));
                }
                std::fs::rename(&near, image)?;
                image
                    .parent()
                    .map_or(Ok(()), |f| std::fs::File::open(f)?.sync_all())
            });
        let _ = std::fs::remove_file(near);
        put
    };
    let old = std::fs::read(image).map_err(|e| e.to_string())?;
    update::write_safely(&folder.join("old"), &old).map_err(|e| e.to_string())?;
    put(bytes, true).map_err(|e| e.to_string())?;
    crate::engine::change_to(version).inspect_err(|_| {
        let _ = put(&old, false);
        let _ = crate::engine::go_back(version);
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{Read, Write},
        net::TcpListener,
        sync::Mutex,
    };

    fn offered(feed: &str, current: &str) -> Option<Value> {
        let feed = serde_json::from_str(feed).unwrap();
        newer(feed, &current.parse().unwrap(), &["windows-x86_64".into()])
    }

    #[test]
    fn only_a_newer_version_for_this_system_is_offered() {
        let feed = |v: &str| {
            format!(
                r#"{{"version":"{v}","notes":"Hi","pub_date":"2026-12-25T10:00:00Z","platforms":{{"windows-x86_64":{{}}}}}}"#
            )
        };
        let found = offered(&feed("0.2.0"), "0.1.0").unwrap();
        assert_eq!(found["version"], "0.2.0");
        assert_eq!(found["date"], "2026-12-25");
        for (new, current) in [
            ("0.1.0", "0.1.0"),
            ("0.1.0", "0.2.0"),
            ("0.2.0-beta.1", "0.2.0"),
        ] {
            assert!(
                offered(&feed(new), current).is_none(),
                "{new} for {current}"
            );
        }
        assert!(offered(&feed("0.2.0"), "0.2.0-beta.3").is_some());
        assert!(offered(&feed("0.2.0-beta.10"), "0.2.0-beta.9").is_some());
        assert!(
            offered(
                r#"{"version":"9.0.0","platforms":{"darwin-aarch64":{}}}"#,
                "0.1.0"
            )
            .is_none()
        );
        // What the feed says while there is no release yet.
        assert!(offered(r#"{"version":"0.0.0","platforms":{}}"#, "0.1.0").is_none());
    }

    /// The first connection breaks in the middle, the second one goes on from there.
    #[test]
    fn a_broken_download_goes_on_where_it_ended() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/x", server.local_addr().unwrap());
        let asked = std::thread::spawn(move || {
            let mut asked = Vec::new();
            for (head, body) in [
                ("200 OK\r\ncontent-length: 10", "01234"),
                ("206 Partial Content\r\ncontent-length: 5", "56789"),
            ] {
                let (mut s, _) = server.accept().unwrap();
                let mut request = [0; 2048];
                let n = s.read(&mut request).unwrap();
                asked.push(String::from_utf8_lossy(&request[..n]).to_lowercase());
                write!(s, "HTTP/1.1 {head}\r\nconnection: close\r\n\r\n{body}").unwrap();
            }
            asked
        });
        let seen = Mutex::new(Vec::new());
        CANCELLED.store(false, Ordering::Relaxed);
        let got = tauri::async_runtime::block_on(download(url.parse().unwrap(), |n, all| {
            seen.lock().unwrap().push((n, all));
        }));
        assert_eq!(got.unwrap().unwrap(), b"0123456789");
        assert_eq!(seen.lock().unwrap().last(), Some(&(10, Some(10))));
        let asked = asked.join().unwrap();
        assert!(!asked[0].contains("range:") && asked[1].contains("range: bytes=5-"));
    }
}
