//! Discord Rich Presence over the local IPC connection.
//!
//! One thread owns the connection. Callers describe the state they want; the thread gets Discord
//! there within Discord's limits. There is no queue, so an old update is never sent after a newer
//! one. Behaviour follows `docs/research/discord.md`.

mod frame;
pub mod payload;
mod transport;

use presence_core::{Rendered, activity::is_app_id, pace::Pace};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    io,
    path::PathBuf,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};
use transport::{Conn, Waiter, Wake, Waker};

pub use presence_core::api::{Connection as Status, DiscordUser as User};

/// Waiting times. Tests shorten them; everything else uses the default.
#[derive(Clone, Debug)]
pub struct Timing {
    pub search: Duration,
    /// Used after `search_fast_for` without Discord.
    pub search_slow: Duration,
    pub search_fast_for: Duration,
    /// Discord may queue a handshake for up to 30 s, so be patient.
    pub ready: Duration,
    pub reply: Duration,
    /// How long something may stay visible that should not be, before the connection is closed.
    pub hide: Duration,
    /// After an ordinary disconnect.
    pub retry: Duration,
    pub signed_out: Duration,
    /// Discord also reports a valid ID as invalid while it is offline, so keep checking.
    pub refused: Duration,
    /// Updates per window, in milliseconds.
    pub updates: (usize, i64),
    /// Handshakes per application and window, in milliseconds.
    pub handshakes: (usize, i64),
}

impl Default for Timing {
    fn default() -> Self {
        let s = Duration::from_secs;
        Self {
            search: s(5),
            search_slow: s(20),
            search_fast_for: s(600),
            ready: s(75),
            reply: s(10),
            hide: Duration::from_millis(1500),
            retry: s(3),
            signed_out: s(30),
            refused: s(180),
            updates: (5, 20_000),
            handshakes: (2, 60_000),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Event {
    Status(Status),
    /// Discord shows this now, or nothing. `dropped` names images it did not recognise. By the
    /// time this arrives, something else may be wanted already.
    Applied {
        activity: Option<Box<Rendered>>,
        dropped: Vec<&'static str>,
    },
    /// Discord refused the activity. It is not sent again until it changes, and what was visible
    /// before is taken away.
    Refused {
        activity: Option<Box<Rendered>>,
        message: String,
    },
}

#[derive(Default)]
struct Wanted {
    app_id: String,
    activity: Option<Rendered>,
    retry: bool,
    stop: bool,
}

struct Shared {
    wanted: Mutex<Wanted>,
    waker: Waker,
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, Wanted> {
        self.wanted.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Handle to the connection thread. Dropping it clears the presence and ends the thread.
pub struct Client {
    shared: Arc<Shared>,
    thread: Option<JoinHandle<()>>,
}

impl Client {
    pub fn start(on_event: impl FnMut(Event) + Send + 'static) -> io::Result<Self> {
        Self::start_with(Timing::default(), transport::candidates, on_event)
    }

    /// Start with custom timing and connection paths, for tests.
    pub fn start_with(
        timing: Timing,
        paths: impl Fn() -> Vec<PathBuf> + Send + 'static,
        on_event: impl FnMut(Event) + Send + 'static,
    ) -> io::Result<Self> {
        let (waiter, waker) = Waiter::new()?;
        let shared = Arc::new(Shared {
            wanted: Mutex::default(),
            waker,
        });
        let worker = Worker {
            shared: shared.clone(),
            waiter,
            pace: Pace::new(timing.updates.0, timing.updates.1),
            handshakes: HashMap::new(),
            timing,
            paths: Box::new(paths),
            emit: Box::new(on_event),
            status: Status::NoAppId,
            started: Instant::now(),
            searching_since: None,
            nonce: 0,
            party_id: format!("ps-{:x}-{:x}", std::process::id(), unix_ms()),
        };
        let thread = thread::Builder::new()
            .name("discord".into())
            .stack_size(128 * 1024)
            .spawn(move || worker.run())?;
        Ok(Self {
            shared,
            thread: Some(thread),
        })
    }

    /// Show this activity, or nothing. Replaces whatever was wanted before.
    pub fn set(&self, app_id: &str, activity: Option<Rendered>) {
        {
            let mut w = self.shared.lock();
            if w.app_id == app_id && w.activity == activity {
                return;
            }
            w.app_id = app_id.to_owned();
            w.activity = activity;
        }
        self.shared.waker.wake();
    }

    /// Look for Discord right away instead of at the next interval.
    pub fn retry_now(&self) {
        self.shared.lock().retry = true;
        self.shared.waker.wake();
    }
}

impl Drop for Client {
    fn drop(&mut self) {
        self.shared.lock().stop = true;
        self.shared.waker.wake();
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
}

fn unix_ms() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis())
}

/// Why a connection ended.
enum End {
    Stop,
    /// Another application ID is wanted.
    Changed,
    /// The activity has to disappear, and asking for it would take too long.
    Hide,
    Lost,
    Closed(i64),
}

impl From<io::Error> for End {
    fn from(_: io::Error) -> Self {
        End::Lost
    }
}

struct Worker {
    shared: Arc<Shared>,
    waiter: Waiter,
    timing: Timing,
    paths: Box<dyn Fn() -> Vec<PathBuf> + Send>,
    emit: Box<dyn FnMut(Event) + Send>,
    status: Status,
    pace: Pace,
    handshakes: HashMap<String, Pace>,
    started: Instant,
    searching_since: Option<Instant>,
    nonce: u64,
    party_id: String,
}

struct Request {
    nonce: String,
    activity: Value,
    /// Where `activity` came from.
    source: Option<Box<Rendered>>,
    sent: Instant,
}

impl Worker {
    fn now_ms(&self) -> i64 {
        self.started.elapsed().as_millis() as i64
    }

    fn status(&mut self, status: Status) {
        if self.status != status {
            self.status = status.clone();
            (self.emit)(Event::Status(status));
        }
    }

    /// Sleep until `delay` has passed, `retry_now` is called, or the application ID changes.
    fn sleep(&mut self, app_id: &str, delay: Option<Duration>) -> Result<(), End> {
        let until = delay.map(|d| Instant::now() + d);
        loop {
            {
                let mut w = self.shared.lock();
                if w.stop {
                    return Err(End::Stop);
                }
                if std::mem::take(&mut w.retry) || w.app_id != app_id {
                    return Ok(());
                }
            }
            let left = until.map(|u| u.saturating_duration_since(Instant::now()));
            if left.is_some_and(|l| l.is_zero()) {
                return Ok(());
            }
            if self.waiter.wait(None, left).is_err() {
                // Without a working wait the loop would spin.
                thread::sleep(Duration::from_secs(1));
            }
        }
    }

    fn run(mut self) {
        loop {
            let app_id = self.shared.lock().app_id.clone();
            let pause = if app_id.is_empty() {
                self.status(Status::NoAppId);
                None
            } else if !is_app_id(&app_id) {
                self.status(Status::AppIdRefused);
                None
            } else {
                match self.connect(&app_id) {
                    Some(End::Stop) => return,
                    Some(End::Changed) => continue,
                    Some(End::Hide) => {
                        (self.emit)(Event::Applied {
                            activity: None,
                            dropped: Vec::new(),
                        });
                        continue;
                    }
                    Some(End::Lost) => {
                        self.status(Status::Searching);
                        Some(self.timing.retry)
                    }
                    Some(End::Closed(4000)) => {
                        self.status(Status::AppIdRefused);
                        Some(self.timing.refused)
                    }
                    Some(End::Closed(4004)) => {
                        self.status(Status::Outdated);
                        None
                    }
                    Some(End::Closed(1000)) => {
                        self.status(Status::SignedOut);
                        Some(self.timing.signed_out)
                    }
                    Some(End::Closed(_)) => {
                        self.status(Status::Searching);
                        Some(self.timing.signed_out)
                    }
                    None => {
                        self.status(Status::Searching);
                        let since = *self.searching_since.get_or_insert_with(Instant::now);
                        let fast = since.elapsed() < self.timing.search_fast_for;
                        Some(if fast {
                            self.timing.search
                        } else {
                            self.timing.search_slow
                        })
                    }
                }
            };
            if self.sleep(&app_id, pause).is_err() {
                return;
            }
        }
    }

    /// Try every path. `None` means Discord was not found.
    fn connect(&mut self, app_id: &str) -> Option<End> {
        let mut end = None;
        for path in (self.paths)() {
            // A path can exist without anyone behind it, so only a connection counts.
            let Ok(conn) = Conn::open(&path) else {
                continue;
            };
            self.searching_since = None;
            let e = match self.session(conn, app_id) {
                Ok(never) => match never {},
                Err(e) => e,
            };
            match e {
                // A sandbox proxy can accept and hang up although Discord is not there.
                End::Lost if !matches!(self.status, Status::Connected { .. }) => {
                    end = Some(End::Lost)
                }
                e => return Some(e),
            }
        }
        end
    }

    fn session(&mut self, mut conn: Conn, app_id: &str) -> Result<std::convert::Infallible, End> {
        self.status(Status::Connecting);
        let (limit, window) = self.timing.handshakes;
        let now = self.now_ms();
        let budget = self
            .handshakes
            .entry(app_id.to_owned())
            .or_insert_with(|| Pace::new(limit, window));
        let wait = budget.wait_ms(now);
        if wait > 0 {
            drop(conn);
            self.sleep(app_id, Some(Duration::from_millis(wait as u64)))?;
            return Err(End::Lost);
        }
        budget.record(now);

        let hello = json!({ "v": 1, "client_id": app_id });
        conn.write_all(&frame::encode(
            frame::HANDSHAKE,
            hello.to_string().as_bytes(),
        ))?;
        let mut decoder = frame::Decoder::default();
        let ready_by = Instant::now() + self.timing.ready;
        let mut ready = false;
        // What Discord shows. A new connection shows nothing.
        let mut shown: Option<Value> = None;
        let mut refused: Option<Value> = None;
        let mut request: Option<Request> = None;
        // Since when something is visible that should not be.
        let mut hide_since: Option<Instant> = None;

        loop {
            let (stop, source) = {
                let mut w = self.shared.lock();
                w.retry = false;
                if w.app_id != app_id && !w.stop {
                    return Err(End::Changed);
                }
                (w.stop, w.activity.clone().map(Box::new))
            };
            let wanted = source
                .as_ref()
                .map(|a| payload::activity(a, &self.party_id));
            if stop {
                // Closing the connection removes the activity as well.
                let _ = conn.write_all(&frame::encode(frame::CLOSE, b"{}"));
                return Err(End::Stop);
            }

            if wanted.is_none() {
                refused = None;
            }
            // What Discord refused must not leave the activity before it on display.
            let is_refused = wanted.is_some() && wanted == refused;
            let target = wanted.filter(|_| !is_refused);

            let visible =
                shown.is_some() || request.as_ref().is_some_and(|r| !r.activity.is_null());
            if target.is_none() && visible {
                let since = *hide_since.get_or_insert_with(Instant::now);
                let limited = request.is_none() && self.pace.wait_ms(self.now_ms()) > 0;
                if limited || since.elapsed() >= self.timing.hide {
                    // Discord takes an activity away with the connection it came from.
                    let _ = conn.write_all(&frame::encode(frame::CLOSE, b"{}"));
                    return Err(if is_refused { End::Lost } else { End::Hide });
                }
            } else {
                hide_since = None;
            }

            let mut deadline = (!ready).then_some(ready_by);
            if let Some(r) = &request {
                deadline = Some(r.sent + self.timing.reply);
            } else if ready && target != shown {
                let now = self.now_ms();
                match self.pace.wait_ms(now) {
                    0 => {
                        self.pace.record(now);
                        self.nonce += 1;
                        let nonce = self.nonce.to_string();
                        let activity = target.unwrap_or(Value::Null);
                        let command = json!({
                            "cmd": "SET_ACTIVITY",
                            "args": { "pid": std::process::id(), "activity": activity },
                            "nonce": nonce,
                        });
                        conn.write_all(&frame::encode(
                            frame::FRAME,
                            command.to_string().as_bytes(),
                        ))?;
                        let sent = Instant::now();
                        deadline = Some(sent + self.timing.reply);
                        request = Some(Request {
                            nonce,
                            source: source.filter(|_| !activity.is_null()),
                            activity,
                            sent,
                        });
                    }
                    wait => deadline = Some(Instant::now() + Duration::from_millis(wait as u64)),
                }
            }
            if let Some(since) = hide_since {
                let at = since + self.timing.hide;
                deadline = Some(deadline.map_or(at, |d| d.min(at)));
            }

            let left = deadline.map(|d| d.saturating_duration_since(Instant::now()));
            match self.waiter.wait(Some(&mut conn), left)? {
                Wake::Woken => continue,
                Wake::Timeout => {
                    let silent = !ready
                        || request
                            .as_ref()
                            .is_some_and(|r| r.sent.elapsed() >= self.timing.reply);
                    if silent {
                        return Err(End::Lost);
                    }
                }
                Wake::Data(bytes) => decoder.push(&bytes),
            }

            while let Some((opcode, body)) = decoder.next()? {
                match opcode {
                    frame::PING => conn.write_all(&frame::encode(frame::PONG, &body))?,
                    frame::CLOSE => {
                        let v: Value = serde_json::from_slice(&body).unwrap_or_default();
                        return Err(End::Closed(v["code"].as_i64().unwrap_or(1006)));
                    }
                    frame::FRAME => {
                        let mut v: Value =
                            serde_json::from_slice(&body).map_err(io::Error::other)?;
                        if v["evt"] == "READY" {
                            ready = true;
                            let user = serde_json::from_value(v["data"]["user"].take())
                                .unwrap_or_default();
                            self.status(Status::Connected { user });
                        } else if let Some(r) = request.take_if(|r| {
                            // An error can come without a nonce, but only one request is open.
                            v["nonce"] == r.nonce.as_str()
                                || (v["evt"] == "ERROR" && v["nonce"].is_null())
                        }) {
                            if v["evt"] == "ERROR" {
                                if r.activity.is_null() {
                                    // It would stay visible, so take it away with the connection.
                                    return Err(End::Lost);
                                }
                                let message = v["data"]["message"]
                                    .as_str()
                                    .unwrap_or("Unknown error")
                                    .to_owned();
                                refused = Some(r.activity);
                                (self.emit)(Event::Refused {
                                    activity: r.source,
                                    message,
                                });
                            } else {
                                let dropped = payload::dropped_images(&r.activity, &v["data"]);
                                shown = Some(r.activity).filter(|a| !a.is_null());
                                // Clearing what stood before a refused activity is no news.
                                if shown.is_some() || refused.is_none() {
                                    refused = None;
                                    (self.emit)(Event::Applied {
                                        activity: r.source,
                                        dropped,
                                    });
                                }
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
    }
}
