//! The core loop. One thread owns all state, reacts to messages and sleeps until the next
//! deadline. Nothing else in the process has a timer.

use crate::{
    clients::Outbox,
    limits,
    sources::{Report, Rules, Sources, hides},
    startup,
    store::{Loaded, Store},
    tray,
};
use presence_core::{
    AppPrivacy, AppRef, Arbiter, Context, Library, Now, Profile, Reason, Rendered, Settings,
    Values, Var,
    activity::{Activity, Playback, RenderInput, is_app_id},
    api::{
        Capabilities, Connection, Everything, FinishedUpdate, Focused, KnownAppInfo, Notice,
        Preview, Request, RuleTest, SeenApp, State, VarInfo,
    },
    apps::{self, CATALOGUE},
    arbiter,
    library::Removed,
    settings::ManualHold,
    vars::Source,
};
use presence_discord::{Client, Event};
use presence_link::{Hello, Role, product::NAME};
use presence_platform::{AppWindow, Handle, MediaInfo, OsEvent, last_input_ms, now};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::{
        Arc,
        mpsc::{Receiver, RecvTimeoutError, SyncSender, TrySendError},
    },
    time::Duration,
};

/// Rapid edits are written together.
const SAVE_DELAY_MS: i64 = 800;
const RECENT_APPS: usize = 24;
/// How long a window may take to connect again before it counts as closed.
const COMING_BACK_MS: i64 = 10_000;
/// Messages handled before deciding again, so that a flood cannot delay private mode.
const ROUND: usize = 64;
/// A failed write is tried again after this long, then less and less often.
const FIRST_RETRY_MS: i64 = 5_000;
const LONGEST_RETRY_MS: i64 = 5 * 60_000;
/// Deleted profiles that can still be brought back.
const UNDO: usize = 20;
/// A wake-up is never planned further ahead, in case the clock or the time zone changes.
const LONGEST_SLEEP_MS: i64 = 60 * 60_000;
const UPDATE_EVERY_MS: i64 = 6 * 3_600_000;
/// Leave the first moments of the session alone.
const FIRST_UPDATE_MS: i64 = 20_000;
/// A check that brought no answer is repeated after this long, then less and less often.
const UPDATE_RETRY_MS: i64 = 10 * 60_000;
/// Connections count from 1, which leaves this number for the system's media controls.
const SYSTEM_MEDIA: u64 = 0;

/// The Discord application that everyone uses who has not chosen one of their own. Discord's terms
/// keep application IDs out of the source of open-source projects, so the build puts it in. A
/// program that was built without one reads it when it starts, or else asks the user.
// `used` keeps it in the file as text, where package.mjs looks for it. Some compilers dissolve it otherwise.
#[used]
static BUILT_IN_APP: Option<&str> = option_env!("PRESENCE_STUDIO_APP_ID");

fn built_in_app() -> String {
    let id = match BUILT_IN_APP {
        Some(id) if !id.is_empty() => id.to_owned(),
        _ => std::env::var("PRESENCE_STUDIO_APP_ID").unwrap_or_default(),
    };
    if is_app_id(&id) { id } else { String::new() }
}

pub enum Msg {
    Os(OsEvent),
    Discord(Event),
    Joined {
        id: u64,
        hello: Hello,
        outbox: Outbox,
    },
    Line {
        id: u64,
        line: Vec<u8>,
    },
    Left {
        id: u64,
    },
    /// Profiles whose shortcut the system refused.
    FailedShortcuts(Vec<String>),
}

/// What the core needs from the outside. Tests replace it.
pub trait Outside {
    fn show(&self, app_id: &str, activity: Option<Rendered>);
    fn retry_discord(&self);
    fn tray(&self, model: presence_platform::TrayModel);
    fn detection(&self, on: bool, keys: Vec<String>);
    fn shortcuts(&self, wanted: Vec<(String, String)>);
    fn media(&self, on: bool);
    fn capabilities(&self) -> Capabilities;
    fn open_interface(&self, args: &[&str]);
    /// Look for an update in a process of its own. `false` if this copy cannot be updated.
    fn look_for_update(&self) -> bool;
    fn startup(&self, on: bool) -> Result<(), String>;
    /// Tell browsers where to find the bridge, or remove that again.
    fn browsers(&self, on: bool);
    fn startup_enabled(&self) -> bool;
    fn now(&self) -> Now;
    fn last_input_ms(&self, now: &Now) -> i64;
}

pub struct Real {
    pub discord: Client,
    pub handle: Handle,
    pub core: SyncSender<Msg>,
}

impl Outside for Real {
    fn show(&self, app_id: &str, activity: Option<Rendered>) {
        self.discord.set(app_id, activity);
    }
    fn retry_discord(&self) {
        self.discord.retry_now();
    }
    fn tray(&self, model: presence_platform::TrayModel) {
        // Without a tray (some Linux desktops) the interface still offers everything.
        self.handle
            .post(move |shell| drop(shell.set_tray(model, tray::icon)));
    }
    fn detection(&self, on: bool, keys: Vec<String>) {
        self.handle.post(move |shell| shell.set_detection(on, keys));
    }
    fn shortcuts(&self, wanted: Vec<(String, String)>) {
        let core = self.core.clone();
        self.handle.post(move |shell| {
            let failed = shell.set_shortcuts(&wanted);
            let _ = core.send(Msg::FailedShortcuts(failed));
        });
    }
    fn media(&self, on: bool) {
        self.handle.post(move |shell| shell.set_media(on));
    }
    fn capabilities(&self) -> Capabilities {
        presence_platform::capabilities()
    }
    fn open_interface(&self, args: &[&str]) {
        let name = if cfg!(windows) {
            "presence-studio.exe"
        } else {
            "presence-studio"
        };
        if let Some(path) = std::env::current_exe()
            .ok()
            .and_then(|e| Some(e.parent()?.join(name)))
            .map(|path| std::env::var_os("APPIMAGE").map_or(path, Into::into))
        {
            let child = std::process::Command::new(path).args(args).spawn();
            // Unix keeps an ended child in the process list until its parent has waited for it.
            #[cfg(unix)]
            if let Ok(mut child) = child {
                let _ = std::thread::Builder::new()
                    .name("interface".into())
                    .stack_size(64 * 1024)
                    .spawn(move || child.wait());
            }
            #[cfg(not(unix))]
            drop(child);
        }
    }
    fn look_for_update(&self) -> bool {
        let can = option_env!("PRESENCE_STUDIO_UPDATE_FEED").is_some()
            && option_env!("PRESENCE_STUDIO_UPDATE_KEY").is_some()
            && presence_link::portable_dir().is_none();
        if can {
            self.open_interface(&["--check-updates"]);
        }
        can
    }
    // A copy with a data folder of its own, as in tests, never touches what the system or the
    // browsers know about the installed one.
    fn startup(&self, on: bool) -> Result<(), String> {
        match (presence_link::is_separate(), on) {
            (false, _) => startup::set(on),
            (true, false) => Ok(()),
            (true, true) => Err("a copy with a separate data folder cannot start by itself".into()),
        }
    }
    fn startup_enabled(&self) -> bool {
        !presence_link::is_separate() && startup::is_enabled()
    }
    fn browsers(&self, on: bool) {
        if !presence_link::is_separate() {
            // A few files or registry keys, but nothing the engine should wait for.
            let _ = std::thread::Builder::new()
                .name("browsers".into())
                .stack_size(128 * 1024)
                .spawn(move || startup::browsers(on));
        }
    }
    fn now(&self) -> Now {
        now()
    }
    fn last_input_ms(&self, now: &Now) -> i64 {
        last_input_ms(now)
    }
}

struct Interface {
    outbox: Outbox,
    /// Not a window, but a program that asks one thing and leaves.
    helper: bool,
}

/// When to try a failed write again.
#[derive(Default)]
struct Retry {
    fails: u32,
    at: i64,
}

impl Retry {
    fn failed(&mut self, now: i64) {
        self.at = now + (FIRST_RETRY_MS << self.fails.min(8)).min(LONGEST_RETRY_MS);
        self.fails += 1;
    }

    fn waits(&self, now: i64) -> bool {
        self.fails > 0 && now < self.at && self.at - now <= LONGEST_RETRY_MS
    }
}

pub struct Engine<O: Outside> {
    out: O,
    /// Empty when this program has no Discord application of its own.
    built_in_app: String,
    store: Store,
    library: Library,
    settings: Settings,
    arbiter: Arbiter,
    context: Context,
    sources: Sources,
    interfaces: BTreeMap<u64, Interface>,
    /// Windows that were let go because they did not read, and may come back.
    lost_windows: BTreeSet<u64>,
    /// When to stop waiting for them.
    last_call_ms: Option<i64>,
    integrations: BTreeMap<u64, Outbox>,
    state: State,
    /// Last application shown to the user as "in front".
    front: Option<AppWindow>,
    recent: Vec<AppWindow>,
    watched: Option<(bool, Vec<String>)>,
    /// Platform keys of watched applications that are open. One application can have several.
    open_keys: BTreeSet<String>,
    /// Private mode as detection, media and integrations know it.
    private: bool,
    /// What Discord shows, as far as it has confirmed that.
    applied: Option<Box<Rendered>>,
    dropped_images: Vec<String>,
    refusal: Option<(Option<Box<Rendered>>, String)>,
    /// Whether browsers were told about the bridge.
    browsers: bool,
    shortcuts: Vec<(String, String)>,
    /// Profiles whose shortcut would take an ordinary key away from every program.
    bad_shortcuts: Vec<String>,
    /// The platform was asked to follow media.
    media: bool,
    player: Option<MediaInfo>,
    unsaved_since: Option<i64>,
    /// Deleted profiles, latest last. The flag says that it was the fallback profile.
    removed: Vec<(Removed, bool)>,
    /// Bytes of the library, never less than there really are.
    library_size: usize,
    library_retry: Retry,
    /// The session on disk, the last one that was tried, and when to try again.
    saved_session: Option<arbiter::Session>,
    tried_session: Option<arbiter::Session>,
    session_retry: Retry,
    next_update_ms: i64,
    /// Update checks without an answer since the last one with an answer.
    unanswered: u32,
    ids: u64,
    quit: bool,
}

type Answer = Result<Value, (&'static str, String)>;

fn ok(value: impl serde::Serialize) -> Answer {
    serde_json::to_value(value).map_err(|e| ("internal", e.to_string()))
}

fn invalid(message: &str) -> (&'static str, String) {
    ("invalid", message.to_owned())
}

impl<O: Outside> Engine<O> {
    pub fn new(out: O, store: Store, finished_update: Option<FinishedUpdate>) -> Self {
        let (library, read_library) = store.library();
        let (mut settings, read_settings) = store.settings();
        let saved_session = store.session();
        let mut notices = Vec::new();
        notices.extend(match read_library {
            Loaded::Good => None,
            Loaded::Previous => Some(Notice::LibraryRestored),
            Loaded::Repaired => Some(Notice::LibraryRepaired),
            Loaded::Newer => Some(Notice::LibraryNewer),
            Loaded::Reset => Some(Notice::LibraryReset),
            Loaded::Unreadable => Some(Notice::Unreadable),
        });
        match read_settings {
            Loaded::Good => {}
            Loaded::Unreadable => {
                if read_library != Loaded::Unreadable {
                    notices.push(Notice::Unreadable);
                }
            }
            how => {
                // They may be older than the last time the user switched something off.
                settings.withdraw_consent();
                let _ = store.save_settings(&settings);
                notices.push(if how == Loaded::Reset {
                    Notice::SettingsReset
                } else {
                    Notice::SettingsRestored
                });
            }
        }
        let mut session = saved_session.clone().unwrap_or_default();
        // The user did not ask for the restart after an update, so nothing may change by it.
        if !settings.startup.restore_last && finished_update.is_none() {
            session.base = None;
            // What was cleared by hand stays away all the same.
            session.hold = session.hold.filter(|h| h.profile.is_none());
        }
        // Nothing may become visible that the user had hidden, or that differs from what they
        // left behind.
        if saved_session.is_none() {
            session.private = true;
            notices.push(Notice::StartedPrivate);
        } else if !notices.is_empty() && (!session.paused || session.paused_until_ms.is_some()) {
            // A pause that ends by itself would not wait for the user.
            (session.paused, session.paused_until_ms) = (true, None);
            notices.push(Notice::StartedPaused);
        }
        let private = session.private;
        let mut arbiter = Arbiter::new(session);
        if finished_update.is_some() {
            arbiter.go_on();
        }
        let now = out.now();
        let built_in_app = built_in_app();
        let state = State {
            finished_update,
            version: env!("CARGO_PKG_VERSION").into(),
            built_in_app: !built_in_app.is_empty(),
            starts_at_login: out.startup_enabled(),
            capabilities: out.capabilities(),
            notices,
            ..Default::default()
        };
        Self {
            built_in_app,
            context: Context {
                last_input_ms: now.unix_ms,
                ..Default::default()
            },
            next_update_ms: now.unix_ms + FIRST_UPDATE_MS,
            unanswered: 0,
            ids: now.unix_ms as u64,
            private,
            // Written at the first chance, so that losing it later is noticed.
            saved_session: None,
            tried_session: None,
            session_retry: Retry::default(),
            library_retry: Retry::default(),
            arbiter,
            out,
            store,
            library_size: limits::size(&library),
            library,
            settings,
            sources: Sources::default(),
            interfaces: BTreeMap::new(),
            lost_windows: BTreeSet::new(),
            last_call_ms: None,
            integrations: BTreeMap::new(),
            state,
            front: None,
            recent: Vec::new(),
            watched: None,
            open_keys: BTreeSet::new(),
            applied: None,
            dropped_images: Vec::new(),
            refusal: None,
            bad_shortcuts: Vec::new(),
            browsers: false,
            shortcuts: Vec::new(),
            media: false,
            player: None,
            unsaved_since: None,
            removed: Vec::new(),
            quit: false,
        }
    }

    /// Runs until quitting. Returns the store, so that the caller decides when its lock ends.
    pub fn run(mut self, inbox: Receiver<Msg>) -> Store {
        self.apply_settings();
        while !self.quit {
            let wake = self.update();
            let sleep = (wake - self.out.now().unix_ms).clamp(0, LONGEST_SLEEP_MS);
            match inbox.recv_timeout(Duration::from_millis(sleep as u64)) {
                Ok(msg) => {
                    self.handle(msg);
                    // Take what else is waiting, then decide once.
                    for msg in inbox.try_iter().take(ROUND) {
                        self.handle(msg);
                    }
                }
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => break,
            }
        }
        self.tell_interfaces(&json!({ "event": "quit" }));
        self.arbiter.leave(&self.out.now());
        self.save(true);
        // Whoever waits to deliver a message is let go, or ending the Discord client would wait
        // for a thread that waits for us.
        drop(inbox);
        self.store
    }

    // ---- messages ----

    pub fn handle(&mut self, msg: Msg) {
        match msg {
            Msg::Os(event) => self.os(event),
            Msg::Discord(event) => self.discord(event),
            Msg::Joined { id, hello, outbox } => match hello.role {
                Role::Interface | Role::Helper => {
                    let helper = hello.role == Role::Helper;
                    if !helper {
                        self.last_call_ms = None;
                    }
                    self.interfaces.insert(id, Interface { outbox, helper });
                }
                role => {
                    let kind = if role == Role::Editor {
                        Source::Editor
                    } else {
                        Source::Browser
                    };
                    self.sources.join(id, kind, &hello.name);
                    self.integrations.insert(id, outbox);
                    self.enforce();
                    self.tell_policy(id);
                }
            },
            Msg::FailedShortcuts(ids) => {
                self.failed_shortcuts(ids);
            }
            Msg::Left { id } => {
                self.sources.leave(id);
                self.integrations.remove(&id);
                let window = self.interfaces.remove(&id).is_some_and(|i| !i.helper);
                if window && self.windows() == 0 {
                    self.save(true);
                    if !self.settings.startup.background {
                        self.quit = true;
                    }
                }
                if self.lost_windows.remove(&id) && self.windows() == 0 {
                    self.last_call_ms = Some(self.out.now().unix_ms + COMING_BACK_MS);
                }
            }
            Msg::Line { id, line } => {
                if self.interfaces.contains_key(&id) {
                    self.request(id, &line);
                } else {
                    // A report that makes no sense still says that the last one is over.
                    let report = serde_json::from_slice::<Report>(&line).unwrap_or_default();
                    self.sources.report(id, report, &self.settings);
                }
            }
        }
    }

    fn os(&mut self, event: OsEvent) {
        let now = self.out.now();
        match event {
            OsEvent::Foreground(app) => self.foreground(app),
            // The list can still be on its way when detection is switched off.
            OsEvent::Listed(keys) if self.detecting() => {
                self.open_keys = keys.into_iter().collect();
                self.count_running();
            }
            OsEvent::Listed(_) => {}
            OsEvent::Opened(key) => self.opened(&key, true, &now),
            OsEvent::Closed(key) => self.opened(&key, false, &now),
            OsEvent::Locked(on) => self.context.locked = on,
            OsEvent::Resumed => self.out.retry_discord(),
            OsEvent::Ending => self.quit = true,
            OsEvent::TrayClick => self.open(None),
            OsEvent::Shortcut(id) => self.pick(&id, None, &now),
            OsEvent::Media(info) => self.player(info),
            OsEvent::Menu(id) => match id.as_str() {
                "pause" => self.arbiter.pause(None),
                "resume" => self.arbiter.resume(),
                "privacy" => self.arbiter.set_private(!self.state.private, None),
                "clear" => self.arbiter.clear(&self.settings, &now),
                "automatic" => self.arbiter.resume_automations(),
                "open" => self.open(None),
                "settings" => self.open(Some("settings")),
                "updates" => self.open(Some("updates")),
                "check-updates" => self.open(Some("check-updates")),
                "quit" => self.quit = true,
                other => {
                    if let Some(id) = other.strip_prefix("profile:") {
                        let id = id.to_owned();
                        // Choosing the profile that is already shown turns it off.
                        if self.state.profile.as_deref() == Some(&id) {
                            self.arbiter.clear(&self.settings, &now);
                        } else {
                            self.pick(&id, None, &now);
                        }
                    }
                }
            },
        }
    }

    fn foreground(&mut self, app: Option<AppWindow>) {
        // A report can still be on its way when detection is switched off.
        let Some(app) = app.filter(|_| self.detecting()) else {
            self.context.active = None;
            self.front = None;
            return;
        };
        // Using this app must not count as leaving the other one.
        if app.key.starts_with("presence-studio") || app.key.starts_with("presence-engine") {
            return;
        }
        self.recent.retain(|a| a.key != app.key);
        self.recent.insert(0, app.clone());
        self.recent.truncate(RECENT_APPS);
        let id = apps::identify(&app.key, &self.library.apps).map(str::to_owned);
        let ignored = self
            .library
            .apps
            .iter()
            .any(|a| a.ignored && Some(&a.id) == id.as_ref());
        if !ignored {
            self.context.active = id;
            self.front = Some(app);
        }
    }

    /// What the system's media controls show becomes one more source of values.
    fn player(&mut self, info: Option<MediaInfo>) {
        // A report can still be on its way when the user switches media off.
        self.player = info.filter(|_| self.following_media());
        let Some(m) = &self.player else {
            return self.sources.leave(SYSTEM_MEDIA);
        };
        let id = apps::identify(&m.app, &self.library.apps);
        let is_browser = apps::is_browser(&m.app);
        let mut apps = self.library.apps.iter();
        let hidden =
            apps.any(|a| hides(a) && (Some(a.id.as_str()) == id || apps::is_player(&m.app, a)));
        let browser = is_browser && !self.settings.integrations.media_from_browsers;
        if hidden || browser {
            return self.sources.leave(SYSTEM_MEDIA);
        }
        let name = id
            .and_then(|id| apps::name_of(id, &self.library.apps))
            .unwrap_or(m.app.trim_end_matches(".exe"));
        let vars = [
            (Var::Track, &m.title),
            (Var::Artist, &m.artist),
            (Var::Album, &m.album),
        ];
        let report = Report {
            active: m.playing,
            vars: vars
                .into_iter()
                .map(|(k, v)| (k.name().to_owned(), v.clone()))
                .collect(),
            playback: m.playing.then_some(Playback {
                start_ms: m.start_ms,
                end_ms: m.end_ms,
            }),
            ..Default::default()
        };
        self.sources.system(SYSTEM_MEDIA, Source::Media, name);
        self.sources.report(SYSTEM_MEDIA, report, &self.settings);
    }

    /// Applications count as running while any of their programs is.
    fn count_running(&mut self) {
        let apps = &self.library.apps;
        let ids = self
            .open_keys
            .iter()
            .filter_map(|k| apps::identify(k, apps));
        let ids: BTreeSet<_> = ids.map(str::to_owned).collect();
        self.context.running = ids.into_iter().collect();
    }

    fn opened(&mut self, key: &str, open: bool, now: &Now) {
        if !self.detecting() {
            return;
        }
        let Some(id) = apps::identify(key, &self.library.apps).map(str::to_owned) else {
            return;
        };
        let before = self.context.running.contains(&id);
        if open {
            self.open_keys.insert(key.to_owned());
        } else {
            self.open_keys.remove(key);
        }
        self.count_running();
        // Steam consists of two programs. It opened with the first and closed with the last.
        if self.context.running.contains(&id) != before {
            self.context.last_input_ms = self.out.last_input_ms(now);
            self.arbiter
                .app_event(open, &id, &self.library, &self.context, now);
        }
    }

    fn discord(&mut self, event: Event) {
        match event {
            Event::Status(c) => {
                if !matches!(c, Connection::Connected { .. }) {
                    (self.applied, self.refusal) = (None, None);
                }
                self.state.connection = c;
            }
            Event::Applied { activity, dropped } => {
                self.applied = activity;
                self.refusal = None;
                self.dropped_images = dropped.into_iter().map(str::to_owned).collect();
            }
            Event::Refused { activity, message } => {
                self.applied = None;
                self.refusal = Some((activity, message));
            }
        }
        let mut s = self.state.clone();
        self.confirm(&mut s);
        self.publish(s, true);
    }

    /// An answer can be about an activity that has been replaced since, so compare.
    fn confirm(&self, s: &mut State) {
        let wanted = s.rendered.as_ref();
        s.confirmed = wanted.is_some() && self.applied.as_deref() == wanted;
        s.dropped_images = match s.confirmed {
            true => self.dropped_images.clone(),
            false => Vec::new(),
        };
        s.refused = match &self.refusal {
            Some((what, message)) if what.as_deref() == wanted => Some(message.clone()),
            _ => None,
        };
    }

    // ---- decisions ----

    fn detecting(&self) -> bool {
        self.settings.detection.enabled && !self.private
    }

    fn following_media(&self) -> bool {
        self.settings.integrations.media && !self.private
    }

    /// Whether the application in front hides what integrations report.
    fn hides_details(&self) -> bool {
        let active = self.context.active.as_ref();
        let mut apps = self.library.apps.iter();
        apps.any(|a| Some(&a.id) == active && a.privacy.hide_details)
    }

    fn playback(&self) -> Playback {
        if self.hides_details() {
            Playback::default()
        } else {
            self.sources.playback()
        }
    }

    fn values(&self, now: &Now, profile: Option<&Profile>, subject: &str, name: &str) -> Values {
        let mut v = if self.hides_details() {
            Values::new()
        } else {
            self.sources.values()
        };
        // The linked application keeps its name while another window is briefly in front.
        let app = match &self.state.reason {
            Reason::App { id } => Some(id.clone()),
            _ => self.context.active.clone(),
        };
        if let Some(app_name) = app
            .as_deref()
            .and_then(|id| apps::name_of(id, &self.library.apps))
            && !self
                .library
                .apps
                .iter()
                .any(|a| Some(&a.id) == app.as_ref() && a.privacy.hide_name)
        {
            v.insert(Var::Application, app_name.to_owned());
        }
        v.insert(Var::Profile, profile.map_or(name, |p| &p.name).to_owned());
        v.insert(
            Var::Activity,
            profile.map_or(subject, |p| &p.subject).to_owned(),
        );
        v.insert(
            Var::Time,
            format!("{:02}:{:02}", now.minute / 60, now.minute % 60),
        );
        v.insert(
            Var::Date,
            format!("{:04}-{:02}-{:02}", now.year, now.month, now.day),
        );
        let days = [
            "Monday",
            "Tuesday",
            "Wednesday",
            "Thursday",
            "Friday",
            "Saturday",
            "Sunday",
        ];
        v.insert(Var::Weekday, days[usize::from(now.weekday % 7)].to_owned());
        v.retain(|k, text| self.settings.permits(*k) && !text.trim().is_empty());
        v
    }

    /// Decide what to show, tell Discord, the tray and the interface, and return the next
    /// deadline.
    pub fn update(&mut self) -> i64 {
        let now = self.out.now();
        // Clocks change between summer and winter time on the hour, and Windows does not always tell.
        let next_hour = i64::from(60 - now.minute % 60) * 60_000 - i64::from(now.ms_in_minute);
        let mut wake = now.unix_ms + next_hour.min(LONGEST_SLEEP_MS);
        self.context.last_input_ms = self.out.last_input_ms(&now);
        self.context.site = self.sources.site();
        self.context.media = self.sources.media_playing();
        let d = self
            .arbiter
            .step(&self.library, &self.settings, &self.context, &now);
        d.wake_ms.into_iter().for_each(|w| wake = wake.min(w));
        if let Some(at) = self
            .last_call_ms
            .filter(|_| !self.settings.startup.background)
        {
            if now.unix_ms >= at {
                self.quit = true;
            }
            wake = wake.min(at);
        }

        if self.arbiter.session().private != self.private {
            self.private = !self.private;
            self.look();
        }

        let mut s = self.state.clone();
        (s.profile, s.reason, s.since_ms, s.pending) =
            (d.outcome.profile, d.outcome.reason, d.since_ms, d.pending);
        let new_reason = self.state.reason != s.reason;
        self.state.reason = s.reason.clone();

        let session = self.arbiter.session();
        (s.holding, s.hold_until_ms) = (self.arbiter.holding(), self.arbiter.hold_until_ms());
        (s.paused, s.paused_until_ms) = (session.paused, session.paused_until_ms);
        (s.private, s.private_until_ms) = (session.private, session.private_until_ms);
        s.sources = self.sources.list(&self.settings);
        s.foreground = self.front.as_ref().map(|a| self.seen(a));

        let profile = s.profile.as_deref().and_then(|id| self.library.profile(id));
        let values = self.values(&now, profile, "", "");
        let app_id;
        (s.rendered, s.missing, app_id) = match profile {
            Some(p) => {
                let input = RenderInput {
                    now,
                    since_ms: d.since_ms,
                    playback: self.playback(),
                    values: &values,
                    fallbacks: &self.settings.fallbacks,
                };
                p.activity
                    .next_change_ms(&input)
                    .into_iter()
                    .for_each(|w| wake = wake.min(w));
                let (mut r, missing) = p.activity.render(&input);
                let app = self.app_id(&p.activity);
                self.name(&app, &mut r);
                (Some(r), missing, app)
            }
            None => (None, Vec::new(), self.app_id(&Activity::default())),
        };
        s.values = values;

        self.confirm(&mut s);
        self.out.show(&app_id, s.rendered.clone());
        self.publish(s, new_reason);

        if let Some(at) = self.save(false) {
            wake = wake.min(at);
        }
        if self.settings.updates.automatic {
            if now.unix_ms >= self.next_update_ms {
                let looks = self.out.look_for_update();
                let pause = UPDATE_RETRY_MS << self.unanswered.min(6);
                self.unanswered += u32::from(looks);
                let pause = if looks {
                    pause.min(UPDATE_EVERY_MS)
                } else {
                    UPDATE_EVERY_MS
                };
                self.next_update_ms = now.unix_ms + pause;
            }
            wake = wake.min(self.next_update_ms);
        }
        wake
    }

    fn app_id(&self, a: &Activity) -> String {
        [
            a.app_id.trim(),
            self.settings.app_id.trim(),
            &self.built_in_app,
        ]
        .into_iter()
        .find(|id| !id.is_empty())
        .unwrap_or_default()
        .to_owned()
    }

    /// Without a name, Discord shows the one its application was registered with. That is right for
    /// an application of the user's own. The shared one must not put words on anybody's profile
    /// that Studio did not show them before.
    fn name(&self, app: &str, r: &mut Rendered) {
        if r.name.is_none() && !app.is_empty() && app == self.built_in_app {
            r.name = Some(NAME.into());
        }
    }

    fn seen(&self, app: &AppWindow) -> SeenApp {
        let id = apps::identify(&app.key, &self.library.apps);
        SeenApp {
            key: app.key.clone(),
            path: app.path.clone(),
            name: id
                .and_then(|id| apps::name_of(id, &self.library.apps))
                .map(str::to_owned),
            id: id.map(str::to_owned),
        }
    }

    /// Store the new state and pass it on, if anything is different.
    fn publish(&mut self, s: State, force: bool) {
        if s == self.state && !force {
            return;
        }
        self.state = s;
        self.refresh_tray();
        if self.windows() > 0 {
            self.tell_interfaces(&json!({ "event": "state", "data": self.state }));
        }
    }

    fn refresh_tray(&self) {
        self.out.tray(tray::model(&self.state, &self.library));
    }

    fn pick(&mut self, id: &str, hold: Option<ManualHold>, now: &Now) {
        if let Some(p) = self.library.profiles.iter_mut().find(|p| p.id == id) {
            p.used_ms = now.unix_ms;
            self.arbiter
                .activate(id, hold.unwrap_or(self.settings.manual_hold), now);
            self.touch(now);
        }
    }

    // ---- interface ----

    fn send(&self, outbox: &Outbox, message: &Value) {
        let mut line = message.to_string().into_bytes();
        line.push(b'\n');
        let _ = outbox.try_send(Arc::new(line));
    }

    fn windows(&self) -> usize {
        self.interfaces.values().filter(|i| !i.helper).count()
    }

    /// Tell every window.
    fn tell_interfaces(&mut self, message: &Value) {
        let mut line = message.to_string().into_bytes();
        line.push(b'\n');
        let line = Arc::new(line);
        // An interface that stopped reading is dropped. Its process will reconnect if alive.
        let lost = &mut self.lost_windows;
        self.interfaces.retain(|id, i| {
            let full =
                !i.helper && matches!(i.outbox.try_send(line.clone()), Err(TrySendError::Full(_)));
            if full {
                lost.insert(*id);
            }
            !full
        });
    }

    /// Tell integrations what they may send, so private values never leave them.
    fn tell_policy(&mut self, id: u64) {
        let Some((kind, outbox)) = self.sources.kind(id).zip(self.integrations.get(&id)) else {
            return;
        };
        let policy = self.policy(kind, self.sources.may_report(id, &self.settings));
        let mut line = policy.to_string().into_bytes();
        line.push(b'\n');
        // One that does not read would keep sending what it may not. It connects again.
        if outbox.try_send(Arc::new(line)).is_err() {
            self.integrations.remove(&id);
            self.sources.leave(id);
        }
    }

    fn policy(&self, kind: Source, on: bool) -> Value {
        let may_send = |v: &&Var| {
            let own =
                v.source() == kind || (kind == Source::Browser && v.source() == Source::Media);
            // Media reported by an allowed page needs no separate switch.
            own && (!v.sensitive() || self.settings.allowed.contains(v))
        };
        let vars: Vec<_> = Var::ALL
            .iter()
            .filter(may_send)
            .filter(|_| on)
            .map(|v| v.name())
            .collect();
        let sites = |wanted: bool| -> Vec<&String> {
            let sites = self.settings.integrations.sites.iter();
            sites
                .filter(|(_, allowed)| on && kind == Source::Browser && **allowed == wanted)
                .map(|(s, _)| s)
                .collect()
        };
        json!({ "event": "policy", "enabled": on, "vars": vars, "sites": sites(true), "sitesOff": sites(false) })
    }

    fn open(&mut self, page: Option<&str>) {
        if self.windows() == 0 {
            match page {
                Some(p) => self.out.open_interface(&["--page", p]),
                None => self.out.open_interface(&[]),
            }
        } else {
            presence_link::hand_over_focus();
            self.tell_interfaces(&json!({ "event": "open", "page": page }));
        }
    }

    fn request(&mut self, client: u64, line: &[u8]) {
        #[derive(Deserialize)]
        struct Envelope {
            id: u64,
            #[serde(flatten)]
            request: Request,
        }
        let (id, answer) = match serde_json::from_slice::<Envelope>(line) {
            Ok(e) => (e.id, self.answer(client, e.request)),
            Err(e) => {
                let id = serde_json::from_slice::<Value>(line)
                    .ok()
                    .and_then(|v| v["id"].as_u64())
                    .unwrap_or(0);
                (id, Err(("invalid", e.to_string())))
            }
        };
        let reply = match answer {
            Ok(v) => json!({ "id": id, "ok": v }),
            Err((code, message)) => {
                json!({ "id": id, "error": { "code": code, "message": message } })
            }
        };
        // First hide, then write that down, and only then say that it is done.
        if self.saved_session.as_ref() != Some(self.arbiter.session()) {
            self.update();
        }
        let mut line = reply.to_string().into_bytes();
        line.push(b'\n');
        // An answer must never get lost: whoever is too slow for them has to connect again.
        if let Some(i) = self.interfaces.get(&client)
            && i.outbox.try_send(Arc::new(line)).is_err()
        {
            if !i.helper {
                self.lost_windows.insert(client);
            }
            self.interfaces.remove(&client);
        }
    }

    fn touch(&mut self, now: &Now) {
        self.unsaved_since.get_or_insert(now.unix_ms);
    }

    fn library_changed(&mut self, client: u64, now: &Now) {
        self.touch(now);
        self.refresh_tray();
        let others: Vec<_> = self
            .interfaces
            .iter()
            .filter(|(id, i)| **id != client && !i.helper)
            .map(|(_, i)| i.outbox.clone())
            .collect();
        if !others.is_empty() {
            let message = json!({ "event": "library", "data": self.library });
            others.iter().for_each(|o| self.send(o, &message));
        }
    }

    fn new_id(&mut self) -> String {
        self.ids += 1;
        format!("{:x}", self.ids)
    }

    fn answer(&mut self, client: u64, request: Request) -> Answer {
        let now = self.out.now();
        let after = |minutes: Option<u32>| minutes.map(|m| now.unix_ms + i64::from(m) * 60_000);
        match request {
            Request::Load => {
                self.state.starts_at_login = self.out.startup_enabled();
                self.state.capabilities = self.out.capabilities();
                return ok(self.everything());
            }
            Request::SaveProfile { mut profile } => {
                limits::profile(&profile).map_err(invalid)?;
                self.room_for(&profile)?;
                let new = self.library.profile(&profile.id).is_none();
                if new && self.library.profiles.len() >= limits::PROFILES {
                    return Err(invalid("too many profiles"));
                }
                if profile.id.is_empty() {
                    profile.id = self.new_id();
                    profile.created_ms = now.unix_ms;
                }
                profile.updated_ms = now.unix_ms;
                self.library.drafts.remove(&profile.id);
                match self
                    .library
                    .profiles
                    .iter_mut()
                    .find(|p| p.id == profile.id)
                {
                    Some(p) => *p = profile.clone(),
                    None => self.library.profiles.push(profile.clone()),
                }
                self.apply_shortcuts();
                self.library_changed(client, &now);
                return ok(profile);
            }
            Request::DeleteProfile { id } => {
                let fallback = self.settings.fallback_profile.as_ref() == Some(&id);
                if fallback {
                    let mut settings = self.settings.clone();
                    settings.fallback_profile = None;
                    self.store_settings(settings)?;
                }
                let removed = self
                    .library
                    .remove_profile(&id)
                    .ok_or_else(|| invalid("unknown profile"))?;
                self.removed.push((removed, fallback));
                if self.removed.len() > UNDO {
                    self.removed.remove(0);
                }
                self.arbiter.forget(&id);
                self.apply_shortcuts();
                self.apply_detection();
                self.library_changed(client, &now);
                // Rules and applications may have changed with it.
                return ok(&self.library);
            }
            Request::UndeleteProfile { id } => {
                let at = self
                    .removed
                    .iter()
                    .rposition(|(r, _)| r.profile.id == id)
                    .ok_or_else(|| invalid("unknown profile"))?;
                // First what can fail, so that it can be tried again.
                if self.removed[at].1 && self.settings.fallback_profile.is_none() {
                    let mut settings = self.settings.clone();
                    settings.fallback_profile = Some(id);
                    self.store_settings(settings)?;
                }
                let (removed, _) = self.removed.remove(at);
                self.library.restore(removed);
                self.apply_shortcuts();
                self.apply_detection();
                self.library_changed(client, &now);
                return ok(self.everything());
            }
            Request::OrderProfiles { ids } => {
                let place = |id: &str| ids.iter().position(|i| i == id).unwrap_or(usize::MAX);
                self.library.profiles.sort_by_cached_key(|p| place(&p.id));
                self.library_changed(client, &now);
            }
            Request::SetDraft { id, activity } => {
                if let Some(a) = &activity {
                    limits::entry(a).map_err(invalid)?;
                    self.room_for(a)?;
                }
                match activity
                    .filter(|a| self.library.profile(&id).is_some_and(|p| p.activity != *a))
                {
                    Some(a) => drop(self.library.drafts.insert(id, a)),
                    None => drop(self.library.drafts.remove(&id)),
                }
                self.touch(&now);
            }
            Request::Activate { id, hold } => {
                self.library
                    .profile(&id)
                    .ok_or_else(|| invalid("unknown profile"))?;
                self.pick(&id, hold, &now);
            }
            Request::Clear => self.arbiter.clear(&self.settings, &now),
            Request::Pause { minutes } => self.arbiter.pause(after(minutes)),
            Request::Resume => self.arbiter.resume(),
            Request::ResumeAutomations => self.arbiter.resume_automations(),
            Request::SetPrivate { on, minutes } => self.arbiter.set_private(on, after(minutes)),
            Request::Render {
                activity,
                profile,
                subject,
            } => {
                let name = self.library.profiles.iter().find(|p| p.id == profile);
                let name = name.map(|p| p.name.as_str()).unwrap_or_default();
                let values = self.values(&now, None, &subject, name);
                // A profile that is not live starts counting when it goes live.
                let since_ms = if self.state.profile.as_ref() == Some(&profile) {
                    self.state.since_ms
                } else {
                    now.unix_ms
                };
                let input = RenderInput {
                    now,
                    since_ms,
                    playback: self.playback(),
                    values: &values,
                    fallbacks: &self.settings.fallbacks,
                };
                let (mut rendered, missing) = activity.render(&input);
                self.name(&self.app_id(&activity), &mut rendered);
                return ok(Preview {
                    rendered,
                    missing,
                    issues: activity.check(),
                });
            }
            Request::SetRules { mut rules } => {
                limits::rules(&rules).map_err(invalid)?;
                self.room_for(&rules)?;
                for r in rules.iter_mut().filter(|r| r.id.is_empty()) {
                    r.id = self.new_id();
                }
                self.library.rules = rules;
                self.library.sanitise();
                self.arbiter.rules_changed();
                self.apply_detection();
                self.library_changed(client, &now);
                return ok(&self.library.rules);
            }
            Request::TestRule { rule } => {
                let facts = arbiter::facts(&self.context, &now);
                return ok(RuleTest {
                    conditions: rule.explain(&facts),
                    matches: rule.matches(&facts),
                    problem: rule.problem().map(str::to_owned),
                });
            }
            Request::SetApps { apps } => {
                limits::apps(&apps).map_err(invalid)?;
                self.room_for(&apps)?;
                let hidden = |apps: &[AppRef]| -> BTreeMap<String, (bool, AppPrivacy)> {
                    let hidden = apps.iter().filter(|a| hides(a) || a.privacy.hide_name);
                    hidden
                        .map(|a| (a.id.clone(), (a.ignored, a.privacy)))
                        .collect()
                };
                let differs = hidden(&apps) != hidden(&self.library.apps);
                let old = std::mem::replace(&mut self.library.apps, apps);
                self.library.sanitise();
                // What is hidden has to stay hidden after a crash, so this does not wait.
                if differs {
                    if let Err(e) = self.store.save_library(&self.library) {
                        self.library.apps = old;
                        return Err(("disk", e.to_string()));
                    }
                    self.unsaved_since = None;
                }
                self.apps_changed();
                self.library_changed(client, &now);
                return ok(&self.library.apps);
            }
            Request::RecentApps => {
                return ok(self.recent.iter().map(|a| self.seen(a)).collect::<Vec<_>>());
            }
            Request::SetSettings { mut settings } => {
                settings.sanitise();
                let channel = self.settings.updates.channel;
                self.store_settings(settings)?;
                self.apply_settings();
                if self.settings.updates.channel != channel {
                    // What was found belongs to the other channel.
                    self.next_update_ms = now.unix_ms;
                    let s = State {
                        update: None,
                        ..self.state.clone()
                    };
                    self.publish(s, false);
                }
                return ok(&self.settings);
            }
            Request::SetStartup { on } => {
                self.out.startup(on).map_err(|e| ("startup", e))?;
                self.state.starts_at_login = self.out.startup_enabled();
                let s = self.state.clone();
                self.publish(s, true);
                let mut settings = self.settings.clone();
                settings.startup.at_login = on;
                self.store_settings(settings)?;
                return ok(self.state.starts_at_login);
            }
            Request::SetFavoriteTemplates { ids } => {
                self.library.favorite_templates = ids;
                self.touch(&now);
            }
            Request::Import { library, replace } => {
                self.import(library, replace)?;
                self.library_size = limits::size(&self.library);
                self.arbiter.rules_changed();
                self.apply_shortcuts();
                self.apps_changed();
                self.library_changed(client, &now);
                return ok(&self.library);
            }
            Request::Erase => {
                if let Err(e) = self.store.erase() {
                    // Whatever is gone already is written again, so that nothing is half there.
                    self.touch(&now);
                    self.saved_session = None;
                    return Err(("disk", e.to_string()));
                }
                self.library = Library::default();
                self.settings = Settings::default();
                self.arbiter = Arbiter::default();
                (self.saved_session, self.tried_session) = (None, None);
                (self.library_retry, self.session_retry) = <_>::default();
                self.state.notices.clear();
                self.removed.clear();
                self.recent.clear();
                self.private = false;
                self.library_size = 0;
                self.apply_settings();
                self.library_changed(client, &now);
                self.unsaved_since = None;
                let startup = match self.out.startup_enabled() {
                    true => self.out.startup(false),
                    false => Ok(()),
                };
                self.state.starts_at_login = self.out.startup_enabled();
                startup.map_err(|e| ("startup", e))?;
                return ok(self.everything());
            }
            Request::RetryDiscord => self.out.retry_discord(),
            Request::DismissNotices => {
                let s = State {
                    notices: Vec::new(),
                    finished_update: None,
                    ..self.state.clone()
                };
                self.publish(s, false);
            }
            Request::UpdateFound { update } => {
                self.unanswered = 0;
                self.next_update_ms = now.unix_ms + UPDATE_EVERY_MS;
                let s = State {
                    update,
                    ..self.state.clone()
                };
                self.publish(s, false);
            }
            Request::Open { page } => {
                self.open(page.as_deref());
            }
            Request::Focus { page } => {
                let mut others = self.interfaces.iter();
                let other = others.any(|(id, i)| *id != client && !i.helper);
                if other {
                    let me = self.interfaces.remove(&client);
                    self.tell_interfaces(&json!({ "event": "open", "page": page }));
                    me.into_iter()
                        .for_each(|i| drop(self.interfaces.insert(client, i)));
                }
                return ok(Focused {
                    other,
                    version: self.state.version.clone(),
                });
            }
            Request::Quit => self.quit = true,
        }
        Ok(Value::Null)
    }

    fn everything(&self) -> Everything {
        let known = CATALOGUE.iter().filter(|a| a.available());
        Everything {
            state: self.state.clone(),
            library: self.library.clone(),
            settings: self.settings.clone(),
            known_apps: known
                .map(|a| KnownAppInfo {
                    id: a.id.into(),
                    name: a.name.into(),
                    starter: a.starter.into(),
                })
                .collect(),
            variables: Var::ALL
                .iter()
                .map(|v| VarInfo {
                    name: *v,
                    source: v.source(),
                    sensitive: v.sensitive(),
                    example: v.example().into(),
                })
                .collect(),
        }
    }

    /// Imported profiles get new identifiers, and everything that refers to them follows. The
    /// library changes only if all of it fits.
    fn import(
        &mut self,
        mut incoming: Library,
        replace: bool,
    ) -> Result<(), (&'static str, String)> {
        use presence_core::Action::*;
        incoming.sanitise();
        let mut next = match replace {
            true => Library::default(),
            false => self.library.clone(),
        };
        if next.profiles.len() + incoming.profiles.len() > limits::PROFILES {
            return Err(invalid("too many profiles"));
        }
        for p in &incoming.profiles {
            limits::profile(p).map_err(invalid)?;
        }
        // A library that replaces everything keeps its names, so that settings and the last choice
        // still find the profiles of a backup.
        let mut names = BTreeMap::new();
        for p in &mut incoming.profiles {
            let id = match replace {
                true => p.id.clone(),
                false => self.new_id(),
            };
            names.insert(std::mem::replace(&mut p.id, id.clone()), id);
        }
        for r in &mut incoming.rules {
            if !replace {
                r.id = self.new_id();
            }
            match &mut r.action {
                Activate { profile } => {
                    *profile = names.get(profile).cloned().unwrap_or_default();
                }
                Rotate { profiles, .. } => {
                    *profiles = profiles
                        .iter()
                        .filter_map(|p| names.get(p).cloned())
                        .collect();
                }
                _ => {}
            }
            // Added automations start switched off, so a shared file cannot change what others
            // see without the user looking at it.
            r.enabled &= replace;
        }
        if replace {
            for a in &mut incoming.apps {
                a.profile = a.profile.as_ref().and_then(|p| names.get(p)).cloned();
            }
            let drafts = std::mem::take(&mut incoming.drafts);
            for (id, draft) in drafts {
                if let Some(id) = names.get(&id) {
                    next.drafts.insert(id.clone(), draft);
                }
            }
            next.favorite_templates = std::mem::take(&mut incoming.favorite_templates);
        } else {
            // For the same reason nothing links itself to a program or takes a key.
            for p in &mut incoming.profiles {
                p.shortcut.clear();
            }
            // Of applications, only those stay that this computer does not know and rules may need.
            incoming
                .apps
                .retain(|a| a.id.starts_with("custom:") && !next.apps.iter().any(|b| b.id == a.id));
            for a in &mut incoming.apps {
                (a.profile, a.ignored) = (None, false);
                // The name comes from a stranger, so it is not shown until the user allows it.
                a.privacy = AppPrivacy {
                    hide_name: true,
                    ..Default::default()
                };
                // A key that belongs to another application would lift what the user hides there.
                a.keys
                    .retain(|k| apps::identify(k, &next.apps).is_none_or(|id| id == a.id));
            }
            incoming.apps.retain(|a| !a.keys.is_empty());
        }
        next.profiles.append(&mut incoming.profiles);
        next.rules.append(&mut incoming.rules);
        next.apps.append(&mut incoming.apps);
        next.sanitise();
        limits::library(&next).map_err(invalid)?;
        self.library = next;
        if replace {
            self.removed.clear();
            self.arbiter.pause(None);
            let fallback = self.settings.fallback_profile.as_ref();
            if fallback.is_some_and(|id| self.library.profile(id).is_none()) {
                let mut settings = self.settings.clone();
                settings.fallback_profile = None;
                // It is only tidier. A name that nobody has does nothing.
                let _ = self.store_settings(settings);
            }
        }
        Ok(())
    }

    // ---- effects ----

    fn apply_settings(&mut self) {
        self.apply_shortcuts();
        self.apply_browsers();
        self.look();
        self.refresh_tray();
    }

    /// Bring everything that observes the user in line with the settings and private mode.
    fn look(&mut self) {
        self.apply_detection();
        self.apply_media();
        self.enforce();
        for id in self.integrations.keys().copied().collect::<Vec<_>>() {
            self.tell_policy(id);
        }
    }

    fn enforce(&mut self) {
        self.sources.enforce(&Rules {
            settings: &self.settings,
            apps: &self.library.apps,
            private: self.private,
        });
    }

    /// The user links, hides or ignores other applications than before.
    fn apps_changed(&mut self) {
        self.count_running();
        // Read the window in front again. If it is ignored now, its name has to go.
        self.context.active = None;
        let front = self.front.take();
        self.foreground(front);
        self.look();
    }

    fn apply_browsers(&mut self) {
        let on = self.settings.integrations.browser;
        // Nothing to remove at the start: switching it off already did that.
        if on != self.browsers {
            self.browsers = on;
            self.out.browsers(on);
        }
    }

    fn apply_detection(&mut self) {
        let on = self.detecting();
        if !on {
            self.context.active = None;
            self.context.running.clear();
            self.open_keys.clear();
            self.front = None;
        }
        let mut keys = BTreeSet::new();
        if on {
            let linked = self
                .library
                .apps
                .iter()
                .filter(|a| a.profile.is_some())
                .map(|a| a.id.as_str());
            let rules = self
                .library
                .rules
                .iter()
                .filter(|r| r.enabled)
                .flat_map(|r| r.watched_apps());
            for id in linked.chain(rules) {
                keys.extend(apps::keys_of(id, &self.library.apps));
            }
        }
        let wanted = (on, keys.into_iter().collect::<Vec<_>>());
        if self.watched.as_ref() != Some(&wanted) {
            // The platform answers with a list of what is open. Until then the old one is right.
            self.out.detection(wanted.0, wanted.1.clone());
            self.watched = Some(wanted);
        }
    }

    fn apply_shortcuts(&mut self) {
        let wanted = self
            .library
            .profiles
            .iter()
            .filter(|p| !p.shortcut.trim().is_empty())
            .map(|p| (p.id.clone(), p.shortcut.trim().to_owned()));
        let (wanted, bad): (Vec<_>, Vec<_>) = wanted.partition(|(_, s)| limits::is_shortcut(s));
        let bad: Vec<_> = bad.into_iter().map(|(id, _)| id).collect();
        let new = wanted != self.shortcuts;
        if new || bad != self.bad_shortcuts {
            self.bad_shortcuts = bad;
            self.failed_shortcuts(Vec::new());
        }
        // Also when only a refused one changed, so that the platform says again what failed.
        if new || !self.bad_shortcuts.is_empty() {
            self.out.shortcuts(wanted.clone());
            self.shortcuts = wanted;
        }
    }

    fn failed_shortcuts(&mut self, mut failed: Vec<String>) {
        failed.extend(self.bad_shortcuts.iter().cloned());
        let s = State {
            failed_shortcuts: failed,
            ..self.state.clone()
        };
        self.publish(s, false);
    }

    fn apply_media(&mut self) {
        let on = self.following_media();
        if on != self.media {
            self.out.media(on);
            self.media = on;
        }
        // Whether this player may be used can have changed as well.
        let player = self.player.take();
        self.player(player);
    }

    // ---- disk ----

    /// Refuse what would make the library too large to be exported and read again.
    fn room_for(&mut self, value: &impl serde::Serialize) -> Result<(), (&'static str, String)> {
        // With its name, its separators and the times that are filled in later.
        let more = limits::size(value) + 200;
        if self.library_size + more > limits::LIBRARY {
            // Things that were replaced or deleted are still counted.
            self.library_size = limits::size(&self.library);
        }
        if self.library_size + more > limits::LIBRARY {
            return Err(invalid("the library is too large"));
        }
        self.library_size += more;
        Ok(())
    }

    /// Write the session if it changed, and return when to try again if that failed.
    fn save_session(&mut self, all: bool) -> Option<i64> {
        let now = self.out.now().unix_ms;
        let session = self.arbiter.session();
        if self.saved_session.as_ref() != Some(session) {
            // A new state is tried at once: it could be private mode.
            let new = self.tried_session.as_ref() != Some(session);
            if all || new || !self.session_retry.waits(now) {
                let session = session.clone();
                if self.store.save_session(&session).is_ok() {
                    self.saved_session = Some(session.clone());
                    self.session_retry = Retry::default();
                } else {
                    // The old one was taken away, see there.
                    self.saved_session = None;
                    self.session_retry.failed(now);
                }
                self.tried_session = Some(session);
            }
        }
        (self.session_retry.fails > 0).then_some(self.session_retry.at)
    }

    /// Write what has changed, and return when to come back. `all` ignores every pause.
    fn save(&mut self, all: bool) -> Option<i64> {
        let now = self.out.now().unix_ms;
        let mut next = self.save_session(all);
        if let Some(since) = self.unsaved_since {
            let mut at = since + SAVE_DELAY_MS;
            let due = now >= at || now < since;
            if all || (due && !self.library_retry.waits(now)) {
                if self.store.save_library(&self.library).is_ok() {
                    self.unsaved_since = None;
                    self.library_retry = Retry::default();
                } else {
                    self.library_retry.failed(now);
                }
            }
            if self.library_retry.fails > 0 {
                at = self.library_retry.at;
            }
            if self.unsaved_since.is_some() {
                next = Some(next.map_or(at, |n: i64| n.min(at)));
            }
        }
        let failing = self.session_retry.fails + self.library_retry.fails > 0;
        if failing != self.state.notices.contains(&Notice::CannotSave) {
            let mut s = self.state.clone();
            s.notices.retain(|n| *n != Notice::CannotSave);
            if failing {
                s.notices.push(Notice::CannotSave);
            }
            self.publish(s, false);
        }
        next
    }

    /// Settings count only once they are on disk. Otherwise the next start would quietly undo
    /// them, which matters most for a switch that hides something.
    fn store_settings(&mut self, settings: Settings) -> Result<(), (&'static str, String)> {
        self.store
            .save_settings(&settings)
            .map_err(|e| ("disk", e.to_string()))?;
        self.settings = settings;
        Ok(())
    }
}

#[cfg(test)]
#[path = "engine_tests.rs"]
mod tests;
