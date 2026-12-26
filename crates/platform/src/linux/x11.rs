//! X11: windows from the window manager's hints, idle time from the server's own counter, and
//! shortcuts from key grabs. One connection, read by the main thread only.

use super::{monitor::Apps, session};
use crate::{AppWindow, shell::OsEvent};
use global_hotkey::hotkey::{Code, HotKey, Modifiers};
use rustix::fd::{AsFd, BorrowedFd};
use std::{collections::HashSet, path::Path};
use x11rb::{
    atom_manager,
    connection::Connection,
    errors::{ConnectionError, ReplyError},
    protocol::{
        Event,
        res::{ClientIdMask, ClientIdSpec, ConnectionExt as _},
        sync::{Alarm, ConnectionExt as _, CreateAlarmAux, Int64, TESTTYPE, VALUETYPE},
        xkb::{self, ConnectionExt as _},
        xproto::{
            AtomEnum, ChangeWindowAttributesAux, ConnectionExt as _, EventMask, GrabMode,
            KeyButMask, Keycode, ModMask, Window,
        },
    },
    rust_connection::RustConnection,
};

atom_manager! {
    Atoms: AtomsCookie { _NET_SUPPORTED, _NET_ACTIVE_WINDOW, _NET_CLIENT_LIST, _NET_WM_PID, }
}

pub struct X11 {
    conn: RustConnection,
    root: Window,
    atoms: Atoms,
    /// The server knows which process is behind a connection. The window can only claim it.
    knows_owner: bool,
    /// Reports that the user went away.
    away: Option<Alarm>,
    /// Windows seen so far, while openings are watched.
    windows: HashSet<Window>,
    wanted: Vec<(String, String)>,
    grabs: Vec<Grab>,
    held: Option<Keycode>,
}

struct Grab {
    key: Keycode,
    mods: ModMask,
    id: String,
}

impl AsFd for X11 {
    fn as_fd(&self) -> BorrowedFd<'_> {
        self.conn.stream().as_fd()
    }
}

impl X11 {
    pub fn connect() -> Option<Self> {
        let (conn, screen) = RustConnection::connect(None).ok()?;
        // On a Wayland desktop this server only knows the applications that still use X11.
        // Half an answer would look like a working one.
        let bridge = conn
            .query_extension(b"XWAYLAND")
            .ok()?
            .reply()
            .ok()?
            .present;
        if bridge || std::env::var("XDG_SESSION_TYPE").is_ok_and(|t| t == "wayland") {
            return None;
        }
        let root = conn.setup().roots.get(screen)?.root;
        let atoms = Atoms::new(&conn).ok()?.reply().ok()?;
        let version = conn
            .res_query_version(1, 2)
            .ok()
            .and_then(|v| v.reply().ok());
        let knows_owner = version.is_some_and(|v| (v.server_major, v.server_minor) >= (1, 2));
        Some(Self {
            conn,
            root,
            atoms,
            knows_owner,
            away: None,
            windows: HashSet::new(),
            wanted: Vec::new(),
            grabs: Vec::new(),
            held: None,
        })
    }

    fn list(&self, property: u32, kind: AtomEnum) -> Result<Vec<u32>, ReplyError> {
        let request = self
            .conn
            .get_property(false, self.root, property, kind, 0, 4096)?;
        Ok(request.reply()?.value32().into_iter().flatten().collect())
    }

    /// Whether a window manager is running that says which window is in use.
    pub fn lists_windows(&self) -> bool {
        let supported = self.list(self.atoms._NET_SUPPORTED, AtomEnum::ATOM);
        supported.is_ok_and(|s| s.contains(&self.atoms._NET_ACTIVE_WINDOW))
    }

    // ---- idle ----

    /// Ask the server to report when the user goes away and when they are back.
    pub fn follow_idle(&mut self) -> bool {
        self.away = self.idle_alarms();
        self.away.is_some()
    }

    fn idle_alarms(&self) -> Option<Alarm> {
        let c = &self.conn;
        c.sync_initialize(3, 1).ok()?.reply().ok()?;
        let counters = c.sync_list_system_counters().ok()?.reply().ok()?.counters;
        let idle = counters.iter().find(|n| n.name == b"IDLETIME")?.counter;
        let value = Int64 {
            hi: 0,
            lo: session::AWAY_MS,
        };
        let alarm = |test| {
            let id = c.generate_id().ok()?;
            let what = CreateAlarmAux::new()
                .counter(idle)
                .value_type(VALUETYPE::ABSOLUTE)
                .value(value)
                .test_type(test)
                .delta(Int64::default())
                .events(1);
            c.sync_create_alarm(id, &what).ok()?.check().ok()?;
            Some(id)
        };
        let away = alarm(TESTTYPE::POSITIVE_TRANSITION)?;
        alarm(TESTTYPE::NEGATIVE_TRANSITION)?;
        let already = c
            .sync_query_counter(idle)
            .ok()?
            .reply()
            .ok()?
            .counter_value
            .lo;
        if already >= session::AWAY_MS {
            session::away(already.into());
        }
        Some(away)
    }

    // ---- windows ----

    /// Start or stop following windows, as `apps` asks.
    pub fn watch(&mut self, apps: &mut Apps) -> Result<(), ReplyError> {
        let mask = if apps.on {
            EventMask::PROPERTY_CHANGE
        } else {
            EventMask::NO_EVENT
        };
        let what = ChangeWindowAttributesAux::new().event_mask(mask);
        self.conn
            .change_window_attributes(self.root, &what)?
            .check()?;
        self.windows.clear();
        if apps.on {
            self.read_list(apps);
            self.read_front(apps);
        }
        Ok(())
    }

    pub fn dispatch(&mut self, apps: &mut Apps) -> Result<(), ConnectionError> {
        // Reading an answer can bring more events with it, so go on until nothing is left.
        loop {
            let (mut front, mut list, mut layout) = (false, false, false);
            while let Some(event) = self.conn.poll_for_event()? {
                match event {
                    Event::PropertyNotify(e) if e.window == self.root => {
                        front |= e.atom == self.atoms._NET_ACTIVE_WINDOW;
                        list |= e.atom == self.atoms._NET_CLIENT_LIST;
                    }
                    Event::SyncAlarmNotify(e) if Some(e.alarm) == self.away => {
                        session::away(e.counter_value.lo.into());
                    }
                    Event::SyncAlarmNotify(_) => session::back(),
                    Event::KeyPress(e) => self.pressed(e.detail, e.state, apps),
                    Event::KeyRelease(e) if self.held == Some(e.detail) => self.held = None,
                    Event::MappingNotify(_) => layout = true,
                    _ => {}
                }
            }
            if !(front || list || layout) {
                return self.conn.flush();
            }
            if list {
                self.read_list(apps);
            }
            // Some window managers keep naming the last window after it was closed.
            if front || list {
                self.read_front(apps);
            }
            if layout && !self.wanted.is_empty() {
                let wanted = std::mem::take(&mut self.wanted);
                self.set_shortcuts(&wanted);
            }
        }
    }

    fn read_list(&mut self, apps: &mut Apps) {
        if !apps.watching() {
            return;
        }
        let list = self.list(self.atoms._NET_CLIENT_LIST, AtomEnum::WINDOW);
        let now: HashSet<Window> = list.unwrap_or_default().into_iter().collect();
        for window in now.difference(&self.windows) {
            if let Some(app) = self.app(*window) {
                apps.opened(&app, (*window).into());
            }
        }
        for window in self.windows.difference(&now) {
            apps.window_closed((*window).into());
        }
        self.windows = now;
    }

    fn read_front(&self, apps: &mut Apps) {
        let active = self.list(self.atoms._NET_ACTIVE_WINDOW, AtomEnum::WINDOW);
        let window = active.unwrap_or_default().into_iter().find(|w| *w != 0);
        apps.front(window.and_then(|w| self.app(w)));
    }

    /// The application behind a window. `None` when the window is already gone.
    fn app(&self, window: Window) -> Option<AppWindow> {
        let c = &self.conn;
        // Three questions, one round trip.
        let class = c.get_property(false, window, AtomEnum::WM_CLASS, AtomEnum::STRING, 0, 256);
        let claim = self.atoms._NET_WM_PID;
        let claim = c.get_property(false, window, claim, AtomEnum::CARDINAL, 0, 1);
        let spec = ClientIdSpec {
            client: window,
            mask: ClientIdMask::LOCAL_CLIENT_PID,
        };
        let owner = self.knows_owner.then(|| c.res_query_client_ids(&[spec]));

        let class = class.ok()?.reply().ok()?.value;
        let claim = claim.ok()?.reply().ok().and_then(|p| p.value32()?.next());
        let owner = owner
            .and_then(|o| o.ok()?.reply().ok())
            .and_then(|o| o.ids.first()?.value.first().copied())
            .filter(|pid| *pid != 0);
        let pid = owner.or(claim).unwrap_or(0);

        let path = std::fs::read_link(format!("/proc/{pid}/exe")).unwrap_or_default();
        // The kernel marks programs that were replaced by an update.
        let path = path
            .to_string_lossy()
            .trim_end_matches(" (deleted)")
            .to_owned();
        let key = class_name(&class).or_else(|| {
            let file = Path::new(&path).file_name()?;
            Some(file.to_string_lossy().to_lowercase())
        })?;
        Some(AppWindow { key, path, pid })
    }

    /// Applications that have a window.
    pub fn apps(&mut self) -> Vec<AppWindow> {
        let mut out: Vec<AppWindow> = Vec::new();
        let windows = self.list(self.atoms._NET_CLIENT_LIST, AtomEnum::WINDOW);
        for app in windows
            .unwrap_or_default()
            .into_iter()
            .filter_map(|w| self.app(w))
        {
            if !out.iter().any(|a| a.key == app.key && a.pid == app.pid) {
                out.push(app);
            }
        }
        out
    }

    // ---- shortcuts ----

    /// Replace all shortcuts and return those that could not be registered.
    pub fn set_shortcuts(&mut self, wanted: &[(String, String)]) -> Vec<String> {
        for g in self.grabs.drain(..) {
            for lock in LOCKS {
                let _ = self.conn.ungrab_key(g.key, self.root, g.mods | lock);
            }
        }
        self.held = None;
        self.wanted = wanted.to_vec();
        if wanted.is_empty() {
            return Vec::new();
        }
        // Without this, holding a key looks like pressing it again and again.
        let _ = self.conn.xkb_use_extension(1, 0).map(|c| c.reply());
        let flag = xkb::PerClientFlag::DETECTABLE_AUTO_REPEAT;
        let none = Default::default();
        let keyboard = xkb::ID::USE_CORE_KBD.into();
        let _ = self
            .conn
            .xkb_per_client_flags(keyboard, flag, flag, none, none, none)
            .map(|c| c.reply());
        let mut failed = Vec::new();
        for (id, keys) in wanted {
            match self.grab(id, keys) {
                Some(grab) => self.grabs.push(grab),
                None => failed.push(id.clone()),
            }
        }
        failed
    }

    fn grab(&self, id: &str, keys: &str) -> Option<Grab> {
        let wanted: HotKey = keys.parse().ok()?;
        let key = self.key_for(keysym(wanted.key)?)?;
        let mut mods = ModMask::default();
        for (on, mask) in [
            (Modifiers::SHIFT, ModMask::SHIFT),
            (Modifiers::CONTROL, ModMask::CONTROL),
            (Modifiers::ALT, ModMask::M1),
            (Modifiers::META, ModMask::M4),
        ] {
            if wanted.mods.contains(on) {
                mods |= mask;
            }
        }
        if self.grabs.iter().any(|g| g.key == key && g.mods == mods) {
            return None;
        }
        let mode = GrabMode::ASYNC;
        let grab = |lock| {
            let request = self
                .conn
                .grab_key(false, self.root, mods | lock, key, mode, mode);
            request.ok()?.check().ok()
        };
        if LOCKS.into_iter().any(|lock| grab(lock).is_none()) {
            // Another program owns it. Let go of the variants that did work.
            for lock in LOCKS {
                let _ = self.conn.ungrab_key(key, self.root, mods | lock);
            }
            return None;
        }
        let id = id.to_owned();
        Some(Grab { key, mods, id })
    }

    /// The key that produces a symbol, preferring the one that needs no modifier for it.
    fn key_for(&self, symbol: u32) -> Option<Keycode> {
        let setup = self.conn.setup();
        let (first, last) = (setup.min_keycode, setup.max_keycode);
        let map = self.conn.get_keyboard_mapping(first, last - first + 1);
        let map = map.ok()?.reply().ok()?;
        let width = usize::from(map.keysyms_per_keycode).max(1);
        let keys = map.keysyms.chunks(width).zip(first..=last);
        keys.filter_map(|(symbols, key)| Some((symbols.iter().position(|s| *s == symbol)?, key)))
            .min()
            .map(|(_, key)| key)
    }

    fn pressed(&mut self, key: Keycode, state: KeyButMask, apps: &Apps) {
        // Ignore Caps Lock, Num Lock and mouse buttons.
        let real = KeyButMask::SHIFT | KeyButMask::CONTROL | KeyButMask::MOD1 | KeyButMask::MOD4;
        let mods = ModMask::from(u16::from(state & real));
        let grab = self.grabs.iter().find(|g| g.key == key && g.mods == mods);
        if self.held != Some(key)
            && let Some(g) = grab
        {
            self.held = Some(key);
            apps.tell(OsEvent::Shortcut(g.id.clone()));
        }
    }
}

/// A grab only matches the exact modifiers, and to X11 Caps Lock and Num Lock are modifiers too.
const LOCKS: [u16; 4] = [0, 1 << 1, 1 << 4, 1 << 1 | 1 << 4];

/// `WM_CLASS` holds an instance name and a class, each ended by a zero.
fn class_name(property: &[u8]) -> Option<String> {
    let mut parts = property.split(|b| *b == 0);
    let (instance, class) = (parts.next()?, parts.next().unwrap_or_default());
    let name = if class.is_empty() { instance } else { class };
    let name = String::from_utf8_lossy(name).trim().to_lowercase();
    (!name.is_empty()).then_some(name)
}

/// X11 symbol of a key in a shortcut. Letters, digits and most punctuation are their own code.
fn keysym(code: Code) -> Option<u32> {
    let name = code.to_string();
    if let Some(c) = name
        .strip_prefix("Key")
        .or_else(|| name.strip_prefix("Digit"))
    {
        let c = c.bytes().next().filter(|_| c.len() == 1)?;
        return Some(c.to_ascii_lowercase().into());
    }
    if let Some(n) = name.strip_prefix('F').and_then(|n| n.parse::<u32>().ok()) {
        return (1..=35).contains(&n).then_some(0xffbd + n);
    }
    if let Some(n) = name
        .strip_prefix("Numpad")
        .and_then(|n| n.parse::<u32>().ok())
    {
        return Some(0xffb0 + n);
    }
    Some(match code {
        Code::Backquote => 0x60,
        Code::Backslash | Code::IntlBackslash => 0x5c,
        Code::BracketLeft => 0x5b,
        Code::BracketRight => 0x5d,
        Code::Comma => 0x2c,
        Code::Equal => 0x3d,
        Code::Minus => 0x2d,
        Code::Period => 0x2e,
        Code::Quote => 0x27,
        Code::Semicolon => 0x3b,
        Code::Slash => 0x2f,
        Code::Space => 0x20,
        Code::Backspace => 0xff08,
        Code::Tab => 0xff09,
        Code::Enter => 0xff0d,
        Code::Pause => 0xff13,
        Code::ScrollLock => 0xff14,
        Code::Escape => 0xff1b,
        Code::Home => 0xff50,
        Code::ArrowLeft => 0xff51,
        Code::ArrowUp => 0xff52,
        Code::ArrowRight => 0xff53,
        Code::ArrowDown => 0xff54,
        Code::PageUp => 0xff55,
        Code::PageDown => 0xff56,
        Code::End => 0xff57,
        Code::PrintScreen => 0xff61,
        Code::Insert => 0xff63,
        Code::ContextMenu => 0xff67,
        Code::Delete => 0xffff,
        Code::NumpadEnter => 0xff8d,
        Code::NumpadMultiply => 0xffaa,
        Code::NumpadAdd => 0xffab,
        Code::NumpadSubtract => 0xffad,
        Code::NumpadDecimal => 0xffae,
        Code::NumpadDivide => 0xffaf,
        Code::AudioVolumeDown => 0x1008_ff11,
        Code::AudioVolumeMute => 0x1008_ff12,
        Code::AudioVolumeUp => 0x1008_ff13,
        Code::MediaPlay | Code::MediaPlayPause => 0x1008_ff14,
        Code::MediaStop => 0x1008_ff15,
        Code::MediaTrackPrevious => 0x1008_ff16,
        Code::MediaTrackNext => 0x1008_ff17,
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_class_names_the_application() {
        assert_eq!(
            class_name(b"jetbrains-idea\0jetbrains-idea\0").unwrap(),
            "jetbrains-idea"
        );
        assert_eq!(class_name(b"code\0Code\0").unwrap(), "code");
        assert_eq!(class_name(b"xterm\0").unwrap(), "xterm");
        assert_eq!(class_name(b"obs\0\0").unwrap(), "obs");
        assert!(class_name(b"").is_none() && class_name(b"\0\0").is_none());
    }

    #[test]
    fn shortcuts_find_their_symbol() {
        for (keys, want) in [
            ("Ctrl+K", 'k' as u32),
            ("Ctrl+Shift+7", '7' as u32),
            ("Alt+F1", 0xffbe),
            ("F12", 0xffc9),
            ("Ctrl+Num5", 0xffb5),
            ("Super+Space", 0x20),
        ] {
            let key: HotKey = keys.parse().unwrap();
            assert_eq!(keysym(key.key), Some(want), "{keys}");
        }
        assert_eq!(keysym(Code::Fn), None);
        assert_eq!(keysym(Code::Find), None);
    }
}
