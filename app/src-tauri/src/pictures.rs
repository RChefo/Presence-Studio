//! Pictures from the computer. Discord only shows pictures that are on the internet, so the user
//! can send one to a free picture host. This is the only place that ever uploads anything:
//! - only after the user agreed to that host, and only what the page drew for this purpose;
//! - without the file's name, and nothing about the user or their profiles;
//! - only to the two hosts below.
//!
//! A chosen picture is first only kept here. Its address starts with `local:` until the user
//! applies the profile. What was uploaded stays beside the profiles too, so the same picture is not
//! sent twice, can be sent again when a host lost it, and can be deleted where the host allows that.

use crate::gifs::{self, Square, TOO_LARGE};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use bytes::Bytes;
use presence_link::{data_dir, update::write_safely};
use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    path::{Path, PathBuf},
    pin::Pin,
    sync::{
        Mutex,
        atomic::{AtomicU64, Ordering},
    },
    task::{Context, Poll},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{
    async_runtime::spawn_blocking,
    ipc::{Channel, InvokeBody, Request, Response},
};

/// img402 keeps pictures up to 1 MB for good.
const MAX_BYTES: usize = 1_000_000;
const MAX_THUMB: usize = 200_000;
const MAX_GIF: usize = 32 << 20;
const MAX_ANSWER: usize = 64 << 10;
/// Discord takes 300 characters, but the service behind it only 256.
const MAX_URL: usize = 256;
const PIECE: usize = 16 << 10;

/// Instead of an address, for a picture that was not uploaded.
const LOCAL: &str = "local:";
const MAX_LOCAL: usize = 40;

const OFFLINE: &str = "offline";
const BUSY: &str = "busy";
const REFUSED: &str = "refused";
const BROKEN: &str = "broken";
const CANCELLED: &str = "cancelled";

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Host {
    #[default]
    Img402,
    Pixhost,
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Item {
    id: String,
    url: String,
    host: Host,
    animated: bool,
    added_ms: u64,
    bytes: u64,
    thumb: String,
    /// Addresses it had before its host lost it. Profiles may still use them.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    was: Vec<String>,
    /// Lets the picture be deleted at the host. Never leaves this program except to that host.
    #[serde(skip_serializing_if = "Option::is_none")]
    key: Option<String>,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Store {
    host: Host,
    agreed: Vec<Host>,
    items: Vec<Item>,
}

/// What the page gets to see.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Shown {
    id: String,
    url: String,
    host: Host,
    animated: bool,
    added_ms: u64,
    bytes: u64,
    thumb: String,
    was: Vec<String>,
    can_delete: bool,
}
#[derive(Serialize)]
pub struct List {
    host: Host,
    agreed: Vec<Host>,
    items: Vec<Shown>,
}

impl Host {
    fn letter(self) -> char {
        match self {
            Self::Img402 => 'i',
            Self::Pixhost => 'p',
        }
    }
}

impl Item {
    fn is_local(&self) -> bool {
        self.url.starts_with(LOCAL)
    }
}

impl From<Item> for Shown {
    fn from(i: Item) -> Self {
        Self {
            can_delete: i.key.is_some(),
            id: i.id,
            url: i.url,
            host: i.host,
            animated: i.animated,
            added_ms: i.added_ms,
            bytes: i.bytes,
            thumb: i.thumb,
            was: i.was,
        }
    }
}
impl From<Store> for List {
    fn from(s: Store) -> Self {
        Self {
            host: s.host,
            agreed: s.agreed,
            items: s.items.into_iter().map(Shown::from).collect(),
        }
    }
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase", tag = "step")]
pub enum Step {
    Preparing,
    Sending { part: f64 },
    Checking,
}

/* The file. */

static FILE: Mutex<()> = Mutex::new(());

fn list_file(dir: &Path) -> PathBuf {
    dir.join("pictures.json")
}
fn copies(dir: &Path) -> PathBuf {
    dir.join("pictures")
}

fn read(dir: &Path) -> Result<Store, String> {
    match fs::read(list_file(dir)) {
        Ok(bytes) => match serde_json::from_slice(&bytes) {
            Ok(store) => Ok(store),
            Err(_) => {
                // Kept, because it may be the only way to delete a picture at its host.
                let _ = fs::rename(list_file(dir), dir.join("pictures.damaged.json"));
                Ok(Store::default())
            }
        },
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Store::default()),
        Err(e) => Err(e.to_string()),
    }
}

fn change<T>(dir: &Path, f: impl FnOnce(&mut Store) -> T) -> Result<T, String> {
    let _only = FILE.lock().unwrap();
    let mut store = read(dir)?;
    let result = f(&mut store);
    let bytes = serde_json::to_vec(&store).map_err(|e| e.to_string())?;
    write_safely(&list_file(dir), &bytes).map_err(|e| e.to_string())?;
    Ok(result)
}

fn look(dir: &Path) -> Result<Store, String> {
    let _only = FILE.lock().unwrap();
    read(dir)
}

/* The commands. */

#[tauri::command]
pub async fn pictures() -> Result<List, String> {
    look(&data_dir()).map(List::from)
}

/// The user chose this host and agreed that pictures there can be opened by anyone.
#[tauri::command]
pub async fn pictures_host(host: Host) -> Result<List, String> {
    let dir = data_dir();
    change(&dir, |s| {
        s.host = host;
        if !s.agreed.contains(&host) {
            s.agreed.push(host);
        }
    })?;
    look(&dir).map(List::from)
}

/// Stays on this computer. The square is `left top side` in a header, the file is the body.
#[tauri::command]
pub async fn picture_gif(request: Request<'_>) -> Result<Response, String> {
    let InvokeBody::Raw(file) = request.body() else {
        return Err(BROKEN.into());
    };
    if file.len() > MAX_GIF {
        return Err(TOO_LARGE.into());
    }
    let square = request
        .headers()
        .get("square")
        .and_then(|h| square(h.to_str().ok()?))
        .ok_or(BROKEN)?;
    let file = file.clone();
    spawn_blocking(move || gifs::cut(&file, square, 950_000))
        .await
        .map_err(|_| BROKEN)?
        .map(Response::new)
}

fn square(text: &str) -> Option<Square> {
    let mut n = text.split(' ').map(|n| n.parse().ok());
    let s = Square {
        left: n.next()??,
        top: n.next()??,
        side: n.next()??,
    };
    n.next().is_none().then_some(s)
}

/// Keep a finished picture on this computer until the profile is applied. Nothing is sent.
#[tauri::command]
pub async fn picture_keep(data: String, animated: bool, thumb: String) -> Result<Shown, String> {
    let bytes = STANDARD.decode(data).map_err(|_| BROKEN)?;
    if !thumb.starts_with("data:image/png;base64,") || thumb.len() > MAX_THUMB {
        return Err(BROKEN.into());
    }
    keep(&data_dir(), bytes, animated, thumb).map(Shown::from)
}

/// The copy on this computer, for the preview.
#[tauri::command]
pub async fn picture_file(id: String) -> Result<Response, String> {
    let job = Job::new(data_dir(), Hosts::real(), |_| {});
    let item = job.find(&id)?;
    fs::read(copies(&job.dir).join(item.id))
        .map(Response::new)
        .map_err(|_| BROKEN.into())
}

/// Forget pictures that were chosen but neither uploaded nor kept in a draft.
#[tauri::command]
pub async fn pictures_tidy(used: Vec<String>) -> Result<(), String> {
    tidy(&data_dir(), &used)
}

/// Upload a picture that was kept here, or use an earlier one. That is only sent again if its host
/// no longer shows it.
#[tauri::command]
pub async fn picture_again(id: String, step: Channel<Step>) -> Result<Shown, String> {
    let job = Job::new(data_dir(), Hosts::real(), move |s| drop(step.send(s)));
    job.again(&id).await.map(Shown::from)
}

static ROUND: AtomicU64 = AtomicU64::new(0);

#[tauri::command]
pub fn picture_cancel() {
    ROUND.fetch_add(1, Ordering::Relaxed);
}

#[tauri::command]
pub async fn picture_remove(id: String) -> Result<(), String> {
    Job::new(data_dir(), Hosts::real(), |_| {})
        .remove(&id)
        .await
}

fn keep(dir: &Path, data: Vec<u8>, animated: bool, thumb: String) -> Result<Item, String> {
    Kind::of(&data).ok_or(BROKEN)?;
    if data.len() > MAX_BYTES {
        return Err(TOO_LARGE.into());
    }
    let id = name('l', &data);
    fs::create_dir_all(copies(dir))
        .and_then(|()| write_safely(&copies(dir).join(&id), &data))
        .map_err(|e| e.to_string())?;
    let item = Item {
        url: format!("{LOCAL}{id}"),
        id,
        animated,
        added_ms: now(),
        bytes: data.len() as u64,
        thumb,
        ..Default::default()
    };
    let lost = change(dir, |s| {
        s.items.retain(|i| i.id != item.id);
        s.items.insert(0, item.clone());
        // Somebody may choose pictures all day without ever applying one.
        let mut n = 0;
        let mut lost = Vec::new();
        s.items.retain(|i| {
            n += usize::from(i.is_local());
            let stays = !i.is_local() || n <= MAX_LOCAL;
            if !stays {
                lost.push(i.id.clone());
            }
            stays
        });
        lost
    })?;
    forget(dir, &lost);
    Ok(item)
}

fn tidy(dir: &Path, used: &[String]) -> Result<(), String> {
    let old = |i: &Item| i.is_local() && !used.contains(&i.url);
    if !look(dir)?.items.iter().any(old) {
        return Ok(());
    }
    let lost = change(dir, |s| {
        let lost: Vec<_> = s
            .items
            .iter()
            .filter(|i| old(i))
            .map(|i| i.id.clone())
            .collect();
        s.items.retain(|i| !old(i));
        lost
    })?;
    forget(dir, &lost);
    Ok(())
}

fn forget(dir: &Path, ids: &[String]) {
    for id in ids.iter().filter(|id| valid(id)) {
        let _ = fs::remove_file(copies(dir).join(id));
    }
}

/* The work. */

/// Where the hosts are. The tests put a small server of their own in their place.
#[derive(Clone)]
struct Hosts {
    img402: String,
    pixhost: String,
    /// Set in the tests, whose server has neither a certificate nor the names of the hosts.
    local: bool,
}

impl Hosts {
    fn real() -> Self {
        Self {
            img402: "https://img402.dev/api/free".into(),
            pixhost: "https://api.pixhost.to".into(),
            local: false,
        }
    }

    /// Only an address of the host itself, which Discord can use as well. Discord lets a picture
    /// move only if its address says what it is.
    fn fits(&self, host: Host, url: &str, kind: Kind) -> bool {
        let ours = |name: &str| match host {
            Host::Img402 => name == "i.img402.dev",
            Host::Pixhost => name
                .strip_prefix('t')
                .and_then(|n| n.strip_suffix(".pixhost.to"))
                .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit())),
        };
        let Ok(parsed) = reqwest::Url::parse(url) else {
            return false;
        };
        let ends = |end: &str| parsed.path().to_ascii_lowercase().ends_with(end);
        url.len() <= MAX_URL
            && (kind.endings().iter().any(|end| ends(end)))
            && (self.local
                || parsed.scheme() == "https"
                    && parsed.port().is_none()
                    && parsed.username().is_empty()
                    && parsed.query().is_none()
                    && parsed.host_str().is_some_and(ours))
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Kind {
    Png,
    Jpeg,
    Webp,
    Gif,
}

impl Kind {
    fn of(b: &[u8]) -> Option<Self> {
        match b {
            [0x89, b'P', b'N', b'G', ..] => Some(Self::Png),
            [0xff, 0xd8, 0xff, ..] => Some(Self::Jpeg),
            [b'G', b'I', b'F', b'8', ..] => Some(Self::Gif),
            [
                b'R',
                b'I',
                b'F',
                b'F',
                _,
                _,
                _,
                _,
                b'W',
                b'E',
                b'B',
                b'P',
                ..,
            ] => Some(Self::Webp),
            _ => None,
        }
    }
    fn endings(self) -> &'static [&'static str] {
        match self {
            Self::Png => &[".png"],
            Self::Jpeg => &[".jpg", ".jpeg"],
            Self::Webp => &[".webp"],
            Self::Gif => &[".gif"],
        }
    }
    fn mime(self) -> &'static str {
        match self {
            Self::Png => "image/png",
            Self::Jpeg => "image/jpeg",
            Self::Webp => "image/webp",
            Self::Gif => "image/gif",
        }
    }
}

/// The answers. Fields that are not needed are not read.
#[derive(Deserialize)]
struct Img402 {
    url: String,
}
#[derive(Deserialize)]
struct Pixhost {
    th_url: String,
    manage_url: Option<String>,
}

struct Job {
    dir: PathBuf,
    hosts: Hosts,
    tell: std::sync::Arc<dyn Fn(Step) + Send + Sync>,
    round: u64,
}

impl Job {
    fn new(dir: PathBuf, hosts: Hosts, tell: impl Fn(Step) + Send + Sync + 'static) -> Self {
        Self {
            dir,
            hosts,
            tell: std::sync::Arc::new(tell),
            round: ROUND.load(Ordering::Relaxed),
        }
    }

    fn cancelled(&self) -> bool {
        ROUND.load(Ordering::Relaxed) != self.round
    }

    fn client(&self) -> Result<reqwest::Client, String> {
        crate::discord::use_ring();
        reqwest::Client::builder()
            .user_agent(concat!("PresenceStudio/", env!("CARGO_PKG_VERSION")))
            .https_only(!self.hosts.local)
            // A removed picture often leads to another one that says so.
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(60))
            .build()
            .map_err(|_| OFFLINE.into())
    }

    /// Send the copy of a picture that was not uploaded yet, or that its host lost. The new entry
    /// takes the place of the old one.
    async fn upload(&self, old: Item) -> Result<Item, String> {
        (self.tell)(Step::Preparing);
        let data = fs::read(copies(&self.dir).join(&old.id)).map_err(|_| BROKEN)?;
        let kind = Kind::of(&data).ok_or(BROKEN)?;
        if data.len() > MAX_BYTES {
            return Err(TOO_LARGE.into());
        }
        let store = look(&self.dir)?;
        let host = store.host;
        if !store.agreed.contains(&host) {
            return Err(REFUSED.into());
        }
        let client = self.client()?;
        let id = name(host.letter(), &data);
        if old.is_local()
            && let Some(known) = store.items.into_iter().find(|i| i.id == id)
        {
            (self.tell)(Step::Checking);
            match self.visible(&client, &known.url, None).await {
                Err(e) if e == BROKEN => {}
                Err(e) => return Err(e),
                Ok(()) => return self.replace(&old, known),
            }
        }
        // Written first, so that a picture on the internet always has its entry and its copy.
        fs::create_dir_all(copies(&self.dir))
            .and_then(|()| write_safely(&copies(&self.dir).join(&id), &data))
            .map_err(|e| e.to_string())?;
        let size = data.len();
        let (url, key) = match self.send(&client, host, kind, data).await {
            Ok(sent) => sent,
            Err(e) => {
                // Unless an earlier upload still needs it.
                if !look(&self.dir)?.items.iter().any(|i| i.id == id) {
                    let _ = fs::remove_file(copies(&self.dir).join(&id));
                }
                return Err(e);
            }
        };
        let item = Item {
            id,
            url,
            host,
            animated: old.animated && host == Host::Img402,
            added_ms: now(),
            bytes: size as u64,
            thumb: old.thumb.clone(),
            was: Vec::new(),
            key,
        };
        let item = self.replace(&old, item)?;
        (self.tell)(Step::Checking);
        // What img402 serves is what it was given. Pixhost draws the picture anew.
        let expected = (host == Host::Img402).then_some(size);
        self.visible(&client, &item.url, expected).await?;
        Ok(item)
    }

    async fn again(&self, id: &str) -> Result<Item, String> {
        let known = self.find(id)?;
        if known.is_local() {
            return self.upload(known).await;
        }
        (self.tell)(Step::Checking);
        match self.visible(&self.client()?, &known.url, None).await {
            Err(e) if e == BROKEN => {}
            Err(e) => return Err(e),
            Ok(()) => return Ok(known),
        }
        self.upload(known).await
    }

    /// Put `item` first in the list, in the place of `old`. Profiles may still use the addresses
    /// it had.
    fn replace(&self, old: &Item, mut item: Item) -> Result<Item, String> {
        let item = change(&self.dir, |s| {
            for i in &mut s.items {
                if i.id == item.id || i.id == old.id {
                    item.was.append(&mut i.was);
                    if i.url != item.url {
                        item.was.push(std::mem::take(&mut i.url));
                    }
                }
            }
            item.was.sort();
            item.was.dedup();
            s.items.retain(|i| i.id != item.id && i.id != old.id);
            s.items.insert(0, item.clone());
            item
        })?;
        if old.id != item.id {
            forget(&self.dir, std::slice::from_ref(&old.id));
        }
        Ok(item)
    }

    async fn remove(&self, id: &str) -> Result<(), String> {
        let item = self.find(id)?;
        if let Some(key) = &item.key {
            let url = format!("{}/management/{key}/delete", self.hosts.pixhost);
            let answer = self.client()?.post(url).send().await.map_err(|_| OFFLINE)?;
            // Not there any more is just as good.
            if !answer.status().is_success() && ![404, 410].contains(&answer.status().as_u16()) {
                return Err(problem(answer.status()).into());
            }
        }
        change(&self.dir, |s| s.items.retain(|i| i.id != id))?;
        let _ = fs::remove_file(copies(&self.dir).join(&item.id));
        Ok(())
    }

    /// Only names that are in the list ever become part of a path.
    fn find(&self, id: &str) -> Result<Item, String> {
        let items = look(&self.dir)?.items;
        items
            .into_iter()
            .find(|i| i.id == id && valid(id))
            .ok_or_else(|| BROKEN.into())
    }

    async fn send(
        &self,
        client: &reqwest::Client,
        host: Host,
        kind: Kind,
        data: Vec<u8>,
    ) -> Result<(String, Option<String>), String> {
        let (address, field, extra) = match host {
            Host::Img402 => (self.hosts.img402.clone(), "image", &[][..]),
            Host::Pixhost => (
                format!("{}/images", self.hosts.pixhost),
                "img",
                // Not for adults only. The largest of its two sizes that it promises to keep the
                // address of. A private address to delete the picture with.
                &[
                    ("content_type", "0"),
                    ("max_th_size", "500"),
                    ("include_manage_url", "1"),
                ][..],
            ),
        };
        let edge = format!("picture-{:016x}", now());
        let mut body = Vec::with_capacity(data.len() + 1024);
        for (name, value) in extra {
            body.extend(
                format!(
                    "--{edge}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n"
                )
                .bytes(),
            );
        }
        // The host needs a name. The real one stays here.
        let end = kind.endings()[0];
        body.extend(
            format!(
                "--{edge}\r\nContent-Disposition: form-data; name=\"{field}\"; filename=\"picture{end}\"\r\nContent-Type: {}\r\n\r\n",
                kind.mime()
            )
            .bytes(),
        );
        body.extend(data);
        body.extend(format!("\r\n--{edge}--\r\n").bytes());

        let length = body.len();
        let request = client
            .post(address)
            .header(
                "content-type",
                format!("multipart/form-data; boundary={edge}"),
            )
            .header("content-length", length)
            .body(reqwest::Body::wrap(Pieces {
                rest: body.into(),
                length,
                round: self.round,
                tell: self.tell.clone(),
            }));
        let answer = request.send().await.map_err(|_| self.lost())?;
        if !answer.status().is_success() {
            return Err(problem(answer.status()).into());
        }
        let answer = whole(answer, MAX_ANSWER).await.map_err(|_| self.lost())?;
        let (url, key) = match host {
            Host::Img402 => {
                let a: Img402 = serde_json::from_slice(&answer).map_err(|_| REFUSED)?;
                (a.url, None)
            }
            Host::Pixhost => {
                let a: Pixhost = serde_json::from_slice(&answer).map_err(|_| REFUSED)?;
                (a.th_url, a.manage_url.as_deref().and_then(key))
            }
        };
        if self.hosts.fits(host, &url, kind) {
            Ok((url, key))
        } else {
            Err(REFUSED.into())
        }
    }

    fn lost(&self) -> String {
        if self.cancelled() { CANCELLED } else { OFFLINE }.into()
    }

    /// Whether everyone gets a picture at this address. A new one may need a moment.
    async fn visible(
        &self,
        client: &reqwest::Client,
        url: &str,
        expected: Option<usize>,
    ) -> Result<(), String> {
        let mut result = BROKEN;
        for wait in [0, 600, 1500] {
            tokio::time::sleep(Duration::from_millis(wait)).await;
            if self.cancelled() {
                return Err(CANCELLED.into());
            }
            result = match client.get(url).send().await {
                Err(_) => OFFLINE,
                Ok(a) if a.status().is_server_error() || a.status().as_u16() == 429 => OFFLINE,
                Ok(a) if a.status() != 200 => BROKEN,
                Ok(a) => match whole(a, MAX_BYTES * 2).await {
                    Err(_) => OFFLINE,
                    Ok(b) if Kind::of(&b).is_none() => BROKEN,
                    Ok(b) if expected.is_some_and(|n| n != b.len()) => BROKEN,
                    Ok(_) => return Ok(()),
                },
            };
        }
        Err(result.into())
    }
}

async fn whole(mut answer: reqwest::Response, limit: usize) -> Result<Vec<u8>, ()> {
    let mut body = Vec::new();
    while let Some(chunk) = answer.chunk().await.map_err(|_| ())? {
        body.extend_from_slice(&chunk);
        if body.len() > limit {
            return Err(());
        }
    }
    Ok(body)
}

fn problem(status: reqwest::StatusCode) -> &'static str {
    match status.as_u16() {
        429 => BUSY,
        413 => TOO_LARGE,
        _ => REFUSED,
    }
}

/// The part of Pixhost's private address that deletes the picture.
fn key(manage_url: &str) -> Option<String> {
    let key = manage_url.trim_end_matches('/').rsplit('/').next()?;
    let good = |b: u8| b.is_ascii_alphanumeric() || b == b'-' || b == b'_';
    ((16..=128).contains(&key.len()) && key.bytes().all(good)).then(|| key.into())
}

/// The same picture at the same host always has the same name.
fn name(first: char, data: &[u8]) -> String {
    let hash = ring::digest::digest(&ring::digest::SHA256, data);
    hash.as_ref()[..12]
        .iter()
        .fold(String::from(first), |s, b| s + &format!("{b:02x}"))
}
fn valid(id: &str) -> bool {
    id.len() == 25 && id.bytes().all(|b| b.is_ascii_alphanumeric())
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

/// Hands the upload over piece by piece, says how far it is, and ends it when the user cancels.
struct Pieces {
    rest: Bytes,
    length: usize,
    round: u64,
    tell: std::sync::Arc<dyn Fn(Step) + Send + Sync>,
}

impl http_body::Body for Pieces {
    type Data = Bytes;
    type Error = io::Error;

    fn poll_frame(
        mut self: Pin<&mut Self>,
        _: &mut Context<'_>,
    ) -> Poll<Option<Result<http_body::Frame<Bytes>, io::Error>>> {
        if self.rest.is_empty() {
            return Poll::Ready(None);
        }
        if ROUND.load(Ordering::Relaxed) != self.round {
            return Poll::Ready(Some(Err(io::ErrorKind::Interrupted.into())));
        }
        let n = PIECE.min(self.rest.len());
        let piece = self.rest.split_to(n);
        let part = 1.0 - self.rest.len() as f64 / self.length as f64;
        (self.tell)(Step::Sending { part });
        Poll::Ready(Some(Ok(http_body::Frame::data(piece))))
    }

    fn size_hint(&self) -> http_body::SizeHint {
        http_body::SizeHint::with_exact(self.rest.len() as u64)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{Read, Write},
        net::{TcpListener, TcpStream},
        sync::{Arc, MutexGuard},
    };

    /// Cancelling reaches every upload of the program, so the tests take turns.
    static TURN: Mutex<()> = Mutex::new(());
    fn turn() -> MutexGuard<'static, ()> {
        TURN.lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\n and the rest of it";
    const THUMB: &str = "data:image/png;base64,AAAA";

    /// A request: its first line, and its body.
    type Asked = Arc<Mutex<Vec<(String, Vec<u8>)>>>;
    type Answer = (u16, Vec<u8>);

    /// A host on this computer that answers with what `reply` says.
    fn host(reply: impl Fn(&str, &str, &[u8]) -> Answer + Send + Sync + 'static) -> (Hosts, Asked) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let asked = Asked::default();
        let (seen, own, reply) = (asked.clone(), base.clone(), Arc::new(reply));
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let (seen, own, reply) = (seen.clone(), own.clone(), reply.clone());
                std::thread::spawn(move || serve(stream, &seen, &own, &*reply));
            }
        });
        let hosts = Hosts {
            img402: format!("{base}/free"),
            pixhost: base,
            local: true,
        };
        (hosts, asked)
    }

    fn serve(
        mut stream: TcpStream,
        seen: &Asked,
        own: &str,
        reply: &dyn Fn(&str, &str, &[u8]) -> Answer,
    ) {
        let mut got = Vec::new();
        let mut buffer = [0; 4096];
        let head = loop {
            if let Some(at) = got.windows(4).position(|w| w == b"\r\n\r\n") {
                break at + 4;
            }
            match stream.read(&mut buffer) {
                Ok(n) if n > 0 => got.extend(&buffer[..n]),
                _ => return,
            }
        };
        let text = String::from_utf8_lossy(&got[..head]).to_lowercase();
        let length: usize = text
            .lines()
            .find_map(|l| l.strip_prefix("content-length: "))
            .map_or(0, |n| n.parse().unwrap());
        while got.len() < head + length {
            match stream.read(&mut buffer) {
                Ok(n) if n > 0 => got.extend(&buffer[..n]),
                _ => return,
            }
        }
        let line = String::from_utf8_lossy(&got[..head])
            .lines()
            .next()
            .unwrap()
            .replace(" HTTP/1.1", "");
        let body = got[head..].to_vec();
        seen.lock().unwrap().push((line.clone(), body.clone()));
        let (status, answer) = reply(own, &line, &body);
        let _ = write!(
            stream,
            "HTTP/1.1 {status} X\r\nContent-Length: {}\r\nLocation: {own}/removed.png\r\nConnection: close\r\n\r\n",
            answer.len()
        );
        let _ = stream.write_all(&answer);
    }

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("ps-pictures-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }
    fn agree(dir: &Path, host: Host) {
        change(dir, |s| {
            s.host = host;
            s.agreed.push(host);
        })
        .unwrap();
    }
    fn run<T>(work: impl Future<Output = T>) -> T {
        tauri::async_runtime::block_on(work)
    }
    fn job(dir: &Path, hosts: &Hosts) -> Job {
        Job::new(dir.into(), hosts.clone(), |_| {})
    }
    fn send(job: &Job, data: &[u8]) -> Result<Item, String> {
        let item = keep(&job.dir, data.to_vec(), false, THUMB.into())?;
        run(job.again(&item.id))
    }
    fn count(asked: &Asked, line: &str) -> usize {
        let asked = asked.lock().unwrap();
        asked.iter().filter(|(l, _)| l.starts_with(line)).count()
    }
    fn good(own: &str, line: &str, _: &[u8]) -> Answer {
        match line {
            "POST /free" => (200, format!(r#"{{"url":"{own}/a.png"}}"#).into()),
            _ => (200, PNG.into()),
        }
    }

    #[test]
    fn nothing_is_sent_before_the_user_agreed() {
        let _turn = turn();
        let dir = folder("consent");
        let (hosts, asked) = host(good);
        assert_eq!(send(&job(&dir, &hosts), PNG).err().unwrap(), REFUSED);
        // To agree to one host is not to agree to the other.
        change(&dir, |s| s.agreed.push(Host::Pixhost)).unwrap();
        assert_eq!(send(&job(&dir, &hosts), PNG).err().unwrap(), REFUSED);
        assert!(asked.lock().unwrap().is_empty());
        // The picture still waits here, only once.
        let items = look(&dir).unwrap().items;
        assert!(items.len() == 1 && items[0].is_local());
    }

    #[test]
    fn a_chosen_picture_stays_here_until_it_is_applied() {
        let _turn = turn();
        let dir = folder("local");
        agree(&dir, Host::Img402);
        let (hosts, asked) = host(good);
        let kept = keep(&dir, PNG.to_vec(), true, THUMB.into()).unwrap();
        assert_eq!(kept.url, format!("local:{}", kept.id));
        assert!(asked.lock().unwrap().is_empty());
        let sent = run(job(&dir, &hosts).again(&kept.id)).unwrap();
        assert!(sent.url.ends_with("/a.png") && sent.animated);
        // A draft that was not updated in time still finds it.
        assert_eq!(sent.was, std::slice::from_ref(&kept.url));
        assert_eq!(look(&dir).unwrap().items.len(), 1);
        assert!(!copies(&dir).join(&kept.id).exists() && copies(&dir).join(&sent.id).exists());
        // Choosing it again and applying it uses what is already there.
        let kept = keep(&dir, PNG.to_vec(), true, THUMB.into()).unwrap();
        let second = run(job(&dir, &hosts).again(&kept.id)).unwrap();
        assert_eq!((second.id, second.url), (sent.id, sent.url));
        assert_eq!(count(&asked, "POST"), 1);
        assert_eq!(look(&dir).unwrap().items.len(), 1);
    }

    #[test]
    fn pictures_that_nobody_applied_are_forgotten() {
        let dir = folder("tidy");
        assert_eq!(
            keep(&dir, b"text".into(), false, THUMB.into())
                .err()
                .unwrap(),
            BROKEN
        );
        let url = |n: usize| {
            let data = [PNG, &n.to_le_bytes()].concat();
            keep(&dir, data, false, THUMB.into()).unwrap().url
        };
        let urls: Vec<_> = (0..MAX_LOCAL + 3).map(url).collect();
        let files = || fs::read_dir(copies(&dir)).unwrap().count();
        assert_eq!(
            (look(&dir).unwrap().items.len(), files()),
            (MAX_LOCAL, MAX_LOCAL)
        );
        change(&dir, |s| {
            s.items.push(Item {
                id: name('i', PNG),
                url: "https://i.img402.dev/a.png".into(),
                ..Default::default()
            })
        })
        .unwrap();
        tidy(&dir, &urls[MAX_LOCAL..]).unwrap();
        let left = look(&dir).unwrap().items;
        assert_eq!((left.len(), files()), (4, 3), "what was uploaded stays too");
        assert!(!left.last().unwrap().is_local());
    }

    #[test]
    fn a_picture_is_sent_once_and_says_how_far_it_is() {
        let _turn = turn();
        let dir = folder("once");
        agree(&dir, Host::Img402);
        let large: Vec<u8> = PNG
            .iter()
            .copied()
            .chain((0..100_000).map(|n| n as u8))
            .collect();
        let copy = large.clone();
        let (hosts, asked) = host(move |own, line, body| match line {
            "GET /a.png" => (200, copy.clone()),
            _ => good(own, line, body),
        });
        let parts = Arc::new(Mutex::new(Vec::new()));
        let told = parts.clone();
        let j = Job::new(dir.clone(), hosts.clone(), move |s| {
            if let Step::Sending { part } = s {
                told.lock().unwrap().push(part);
            }
        });
        let first = send(&j, &large).unwrap();
        let parts = parts.lock().unwrap();
        assert!(parts.len() > 5 && parts.is_sorted() && *parts.last().unwrap() == 1.0);
        let second = send(&job(&dir, &hosts), &large).unwrap();
        assert_eq!((first.id, first.url), (second.id, second.url));
        assert_eq!(count(&asked, "POST"), 1);
        assert_eq!(look(&dir).unwrap().items.len(), 1);
        // Exactly the picture went out, under a name that says nothing.
        let asked = asked.lock().unwrap();
        let body = &asked[0].1;
        assert!(body.windows(large.len()).any(|w| w == large));
        let text = String::from_utf8_lossy(body);
        assert!(text.contains("name=\"image\"; filename=\"picture.png\""));
    }

    #[test]
    fn a_lost_picture_is_sent_again_from_the_copy() {
        let _turn = turn();
        let dir = folder("again");
        agree(&dir, Host::Img402);
        let sent = Arc::new(AtomicU64::new(0));
        let n = sent.clone();
        let (hosts, asked) = host(move |own, line, _| match line {
            "POST /free" => {
                let n = n.fetch_add(1, Ordering::Relaxed) + 1;
                (200, format!(r#"{{"url":"{own}/{n}.png"}}"#).into())
            }
            // The first one was removed after it had been seen.
            "GET /1.png" if n.load(Ordering::Relaxed) > 0 && dir_has_flag() => (302, vec![]),
            _ => (200, PNG.into()),
        });
        FLAG.store(0, Ordering::Relaxed);
        let first = send(&job(&dir, &hosts), PNG).unwrap();
        assert_eq!(
            run(job(&dir, &hosts).again(&first.id)).unwrap().url,
            first.url
        );
        assert_eq!(count(&asked, "POST"), 1);
        FLAG.store(1, Ordering::Relaxed);
        let second = run(job(&dir, &hosts).again(&first.id)).unwrap();
        assert!(second.url.ends_with("/2.png"));
        assert!(second.was.contains(&first.url));
        assert_eq!(look(&dir).unwrap().items.len(), 1);
        assert!(copies(&dir).join(&second.id).exists());
    }
    static FLAG: AtomicU64 = AtomicU64::new(0);
    fn dir_has_flag() -> bool {
        FLAG.load(Ordering::Relaxed) == 1
    }

    #[test]
    fn problems_have_names_and_leave_no_entry() {
        let _turn = turn();
        for (status, answer, name) in [
            (429, "", BUSY),
            (413, "", TOO_LARGE),
            (500, "", REFUSED),
            (200, "<html>", REFUSED),
            (200, r#"{"url":"ftp://elsewhere/a.exe"}"#, REFUSED),
        ] {
            let dir = folder("problems");
            agree(&dir, Host::Img402);
            let (hosts, _) = host(move |_, _, _| (status, answer.into()));
            assert_eq!(send(&job(&dir, &hosts), PNG).err().unwrap(), name);
            // Only the choice is left, to try again.
            let items = look(&dir).unwrap().items;
            assert!(items.len() == 1 && items[0].is_local());
            assert_eq!(fs::read_dir(copies(&dir)).unwrap().count(), 1);
        }
        let dir = folder("nobody");
        agree(&dir, Host::Img402);
        let hosts = Hosts {
            img402: "http://127.0.0.1:9/free".into(),
            pixhost: String::new(),
            local: true,
        };
        assert_eq!(send(&job(&dir, &hosts), PNG).err().unwrap(), OFFLINE);
        assert_eq!(send(&job(&dir, &hosts), b"text").err().unwrap(), BROKEN);
    }

    #[test]
    fn a_host_that_shows_nothing_is_noticed() {
        let _turn = turn();
        let dir = folder("empty");
        agree(&dir, Host::Img402);
        // Taken, but the file is empty. One of the hosts that were tried does this.
        let (hosts, _) = host(|own, line, body| match line {
            "POST /free" => good(own, line, body),
            _ => (200, vec![]),
        });
        assert_eq!(send(&job(&dir, &hosts), PNG).err().unwrap(), BROKEN);
    }

    #[test]
    fn cancelling_ends_the_upload() {
        let _turn = turn();
        let dir = folder("cancel");
        agree(&dir, Host::Img402);
        let (hosts, asked) = host(good);
        let j = Job::new(dir.clone(), hosts, |s| {
            if matches!(s, Step::Sending { .. }) {
                picture_cancel();
            }
        });
        let large = [PNG, &vec![7; 500_000]].concat();
        assert_eq!(send(&j, &large).err().unwrap(), CANCELLED);
        assert!(asked.lock().unwrap().is_empty());
        assert!(look(&dir).unwrap().items.iter().all(Item::is_local));
    }

    #[test]
    fn pixhost_pictures_can_be_deleted_and_the_key_stays_here() {
        let _turn = turn();
        const KEY: &str = "wmY11cMLoVJ1FHRFXQ45_-hdxygsn";
        let dir = folder("delete");
        agree(&dir, Host::Pixhost);
        FLAG.store(0, Ordering::Relaxed);
        let (hosts, asked) = host(|own, line, _| {
            match line {
            "POST /images" => (
                200,
                format!(
                    r#"{{"th_url":"{own}/t.png","show_url":"x","manage_url":"https://pixhost.to/manage/{KEY}"}}"#
                )
                .into(),
            ),
            "GET /t.png" => (200, PNG.into()),
            _ if dir_has_flag() => (200, vec![]),
            _ => (503, vec![]),
        }
        });
        let item = send(&job(&dir, &hosts), PNG).unwrap();
        let shown = serde_json::to_string(&Shown::from(item.clone())).unwrap();
        assert!(shown.contains(r#""canDelete":true"#) && !shown.contains(KEY));
        // The host did not do it, so the entry with the key has to stay.
        assert_eq!(
            run(job(&dir, &hosts).remove(&item.id)).unwrap_err(),
            REFUSED
        );
        assert_eq!(look(&dir).unwrap().items.len(), 1);
        FLAG.store(1, Ordering::Relaxed);
        run(job(&dir, &hosts).remove(&item.id)).unwrap();
        assert_eq!(count(&asked, &format!("POST /management/{KEY}/delete")), 2);
        assert!(look(&dir).unwrap().items.is_empty());
        assert!(!copies(&dir).join(&item.id).exists());
        FLAG.store(0, Ordering::Relaxed);
    }

    /// The real hosts, with three made-up pictures. The two at img402 stay there, because it has no
    /// way to delete them: `cargo test -p presence-studio real_hosts -- --ignored --nocapture`
    #[test]
    #[ignore = "publishes pictures on the internet"]
    fn real_hosts_take_show_and_delete_pictures() {
        let _turn = turn();
        let dir = folder("real");
        agree(&dir, Host::Img402);
        let drawing = include_bytes!("../../dev/look-star.png");
        let square = crate::gifs::Square {
            left: 0,
            top: 0,
            side: 96,
        };
        let moving = crate::gifs::cut(&crate::gifs::sample(96, 96, 12), square, MAX_BYTES).unwrap();
        for (data, animated) in [(&drawing[..], false), (&moving[..], true)] {
            let work = job(&dir, &Hosts::real());
            let kept = keep(&dir, data.to_vec(), animated, THUMB.into()).unwrap();
            let item = run(work.again(&kept.id)).unwrap();
            println!("img402: {} ({} bytes)", item.url, item.bytes);
            let back = run(async {
                let answer = work.client().unwrap().get(&item.url).send().await.unwrap();
                whole(answer, MAX_BYTES).await.unwrap()
            });
            assert!(back == data, "what comes back is what was sent");
        }

        agree(&dir, Host::Pixhost);
        let work = job(&dir, &Hosts::real());
        let item = send(&work, include_bytes!("../../dev/look-album.png")).unwrap();
        println!(
            "Pixhost: {}, can be deleted: {}",
            item.url,
            item.key.is_some()
        );
        run(work.remove(&item.id)).unwrap();
        assert!(!look(&dir).unwrap().items.iter().any(|i| i.id == item.id));
        // Copies on the way may live a little longer than the picture.
        let status =
            run(async { work.client().unwrap().get(&item.url).send().await.unwrap() }).status();
        println!("Pixhost, right after deleting: {status}");
    }

    #[test]
    fn only_addresses_of_the_hosts_are_taken() {
        let h = Hosts::real();
        let long = format!("https://i.img402.dev/{}.png", "a".repeat(MAX_URL));
        for (host, url, kind, fits) in [
            (
                Host::Img402,
                "https://i.img402.dev/0kce.png",
                Kind::Png,
                true,
            ),
            (
                Host::Img402,
                "https://i.img402.dev/0kce.png",
                Kind::Gif,
                false,
            ),
            (
                Host::Img402,
                "http://i.img402.dev/0kce.png",
                Kind::Png,
                false,
            ),
            (
                Host::Img402,
                "https://i.img402.dev:8443/a.png",
                Kind::Png,
                false,
            ),
            (
                Host::Img402,
                "https://i.img402.dev.example/a.png",
                Kind::Png,
                false,
            ),
            (
                Host::Img402,
                "https://i.img402.dev@x.example/a.png",
                Kind::Png,
                false,
            ),
            (
                Host::Img402,
                "https://i.img402.dev/a?b=.png",
                Kind::Png,
                false,
            ),
            (Host::Img402, &long, Kind::Png, false),
            (
                Host::Pixhost,
                "https://t3.pixhost.to/thumbs/8/9_a.jpg",
                Kind::Jpeg,
                true,
            ),
            (
                Host::Pixhost,
                "https://t.pixhost.to/thumbs/8/9_a.jpg",
                Kind::Jpeg,
                false,
            ),
            (
                Host::Pixhost,
                "https://tx.pixhost.to/thumbs/8/9_a.jpg",
                Kind::Jpeg,
                false,
            ),
            (
                Host::Pixhost,
                "https://i.img402.dev/a.jpg",
                Kind::Jpeg,
                false,
            ),
        ] {
            assert_eq!(h.fits(host, url, kind), fits, "{url}");
        }
    }

    #[test]
    fn a_damaged_list_is_kept_aside() {
        let dir = folder("damaged");
        fs::write(list_file(&dir), b"{ not whole").unwrap();
        assert!(look(&dir).unwrap().items.is_empty());
        assert_eq!(
            fs::read(dir.join("pictures.damaged.json")).unwrap(),
            b"{ not whole"
        );
    }

    #[test]
    fn squares_and_names_from_the_page_are_checked() {
        assert!(square("1 2 3").is_some());
        for bad in ["", "1 2", "1 2 3 4", "-1 2 3", "a b c"] {
            assert!(square(bad).is_none(), "{bad}");
        }
        assert!(valid(&name('p', PNG)));
        assert!(!valid("../../../../settings.json"));
        assert_ne!(name('p', PNG), name('i', PNG));
        assert_eq!(key("https://pixhost.to/manage/../x"), None);
    }
}
