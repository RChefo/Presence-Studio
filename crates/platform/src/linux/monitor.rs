//! Application detection: which application is in front, and which watched ones are open.

use super::{
    event_loop::{FIRST_PROCESS, Loop, listen},
    session,
    wayland::Wayland,
    x11::X11,
};
use crate::{
    AppWindow,
    shell::{Emit, OsEvent},
};
use rustix::{
    fd::{AsFd, BorrowedFd, OwnedFd},
    process::{Pid, PidfdFlags, pidfd_open},
};
use std::{cell::RefCell, collections::HashSet, env, io, rc::Rc, sync::atomic::Ordering::Relaxed};

/// Everything that belongs to the main thread.
pub struct Native {
    pub display: Option<Display>,
    pub apps: Apps,
}

pub enum Display {
    X11(Box<X11>),
    Wayland(Box<Wayland>),
}

impl Display {
    pub fn open() -> Option<Self> {
        let set = |name| env::var_os(name).is_some_and(|v| !v.is_empty());
        if (set("WAYLAND_DISPLAY") || set("WAYLAND_SOCKET"))
            && let Some(w) = Wayland::connect()
        {
            return Some(Self::Wayland(Box::new(w)));
        }
        X11::connect().map(|x| Self::X11(Box::new(x)))
    }

    pub fn lists_windows(&self) -> bool {
        match self {
            Self::X11(x) => x.lists_windows(),
            Self::Wayland(w) => w.lists_windows(),
        }
    }

    /// Start following idle time and record what this session offers.
    pub fn start(&mut self) {
        let (idle, shortcuts) = match self {
            Self::X11(x) => (x.follow_idle(), true),
            Self::Wayland(w) => (w.follow_idle(), false),
        };
        session::WINDOWS.store(self.lists_windows(), Relaxed);
        session::IDLE.store(idle, Relaxed);
        session::SHORTCUTS.store(shortcuts, Relaxed);
    }

    pub fn dispatch(&mut self, apps: &mut Apps) -> io::Result<()> {
        match self {
            Self::X11(x) => x.dispatch(apps).map_err(io::Error::other),
            Self::Wayland(w) => w.dispatch(apps),
        }
    }

    fn watch(&mut self, apps: &mut Apps) {
        match self {
            // Fails only when the connection is lost, which the next wait notices.
            Self::X11(x) => {
                let _ = x.watch(apps);
                apps.listed();
            }
            // The list arrives with the first batch of events.
            Self::Wayland(w) => w.watch(apps.on),
        }
    }
}

impl AsFd for Display {
    fn as_fd(&self) -> BorrowedFd<'_> {
        match self {
            Self::X11(x) => x.as_fd(),
            Self::Wayland(w) => w.as_fd(),
        }
    }
}

/// What is asked for, and what is known. The backends report windows, this tells the engine.
pub struct Apps {
    emit: Emit,
    epoll: Rc<OwnedFd>,
    pub on: bool,
    keys: HashSet<String>,
    open: Vec<Open>,
    /// Last application reported to be in front.
    front: Option<Option<AppWindow>>,
    /// Collects what is open already, until [`Apps::listed`].
    listing: Option<Vec<String>>,
}

struct Open {
    key: String,
    window: u64,
    /// The process and what becomes readable when it exits.
    process: Option<(u64, OwnedFd)>,
}

impl Apps {
    pub fn new(emit: Emit, epoll: Rc<OwnedFd>) -> Self {
        Self {
            emit,
            epoll,
            on: false,
            keys: HashSet::new(),
            open: Vec::new(),
            front: None,
            listing: None,
        }
    }

    pub fn tell(&self, event: OsEvent) {
        (self.emit)(event);
    }

    /// Whether anybody wants to know about applications opening and closing.
    pub fn watching(&self) -> bool {
        self.on && !self.keys.is_empty()
    }

    pub fn front(&mut self, app: Option<AppWindow>) {
        if self.on && self.front.as_ref() != Some(&app) {
            self.front = Some(app.clone());
            self.tell(OsEvent::Foreground(app));
        }
    }

    /// A window exists. Follows its process until that exits, like on the other systems. Without
    /// a process the window itself has to do.
    pub fn opened(&mut self, app: &AppWindow, window: u64) {
        let pid = u64::from(app.pid);
        // One process can be several applications: LibreOffice has a name for each of its parts.
        let known = |o: &Open| match &o.process {
            Some((p, _)) => *p == pid && o.key == app.key,
            None => o.window == window,
        };
        if !self.on || !self.keys.contains(&app.key) || self.open.iter().any(known) {
            return;
        }
        let process = Pid::from_raw(app.pid as i32).and_then(|p| {
            let fd = pidfd_open(p, PidfdFlags::empty()).ok()?;
            listen(&self.epoll, &fd, FIRST_PROCESS + pid).ok()?;
            Some((pid, fd))
        });
        let first = !self.open.iter().any(|o| o.key == app.key);
        self.open.push(Open {
            key: app.key.clone(),
            window,
            process,
        });
        if first {
            match &mut self.listing {
                Some(list) => list.push(app.key.clone()),
                None => self.tell(OsEvent::Opened(app.key.clone())),
            }
        }
    }

    /// The display has reported every window there is.
    pub fn listed(&mut self) {
        if let Some(list) = self.listing.take() {
            self.tell(OsEvent::Listed(list));
        }
    }

    pub fn window_closed(&mut self, window: u64) {
        self.gone(|o| o.process.is_none() && o.window == window);
    }

    pub fn exited(&mut self, pid: u64) {
        self.gone(|o| o.process.as_ref().is_some_and(|(p, _)| *p == pid));
    }

    fn gone(&mut self, which: impl Fn(&Open) -> bool) {
        let Some(at) = self.open.iter().position(which) else {
            return;
        };
        let was = self.open.swap_remove(at);
        if !self.open.iter().any(|o| o.key == was.key) {
            if let Some(list) = &mut self.listing {
                return list.retain(|k| *k != was.key);
            }
            self.tell(OsEvent::Closed(was.key));
        }
    }
}

pub struct Monitor(Rc<RefCell<Native>>);

impl Monitor {
    pub fn new(_: Emit, native: &Loop) -> Self {
        Self(native.native())
    }

    pub fn set(&mut self, on: bool, watch: Vec<String>) {
        let keys: HashSet<String> = watch.into_iter().filter(|_| on).collect();
        let native = &mut *self.0.borrow_mut();
        let apps = &mut native.apps;
        if on == apps.on && keys == apps.keys {
            return;
        }
        // Start over, so that what is already open is reported for the new list.
        (apps.on, apps.keys, apps.front) = (on, keys, None);
        apps.open.clear();
        apps.listing = on.then(Vec::new);
        match &mut native.display {
            Some(display) => display.watch(apps),
            None => apps.listed(),
        }
    }
}

pub struct Shortcuts(Rc<RefCell<Native>>);

impl Shortcuts {
    pub fn new(_: Emit, native: &Loop) -> Self {
        Self(native.native())
    }

    /// Wayland gives applications no say in shortcuts, so there every one is refused.
    pub fn set(&mut self, wanted: &[(String, String)]) -> Vec<String> {
        match &mut self.0.borrow_mut().display {
            Some(Display::X11(x)) => x.set_shortcuts(wanted),
            _ => wanted.iter().map(|(id, _)| id.clone()).collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rustix::event::epoll;
    use std::{
        process::{Child, Command},
        sync::{
            Arc,
            mpsc::{Receiver, channel},
        },
    };

    fn apps(keys: &[&str]) -> (Apps, Receiver<OsEvent>) {
        let (tell, told) = channel();
        let epoll = Rc::new(epoll::create(epoll::CreateFlags::CLOEXEC).unwrap());
        let mut apps = Apps::new(Arc::new(move |e| drop(tell.send(e))), epoll);
        apps.on = true;
        apps.keys = keys.iter().map(|k| (*k).to_owned()).collect();
        (apps, told)
    }

    fn app(key: &str, pid: u32) -> AppWindow {
        AppWindow {
            key: key.into(),
            path: String::new(),
            pid,
        }
    }

    fn news(told: &Receiver<OsEvent>) -> Vec<String> {
        let name = |e| match e {
            OsEvent::Opened(k) => format!("+{k}"),
            OsEvent::Closed(k) => format!("-{k}"),
            e => format!("{e:?}"),
        };
        told.try_iter().map(name).collect()
    }

    fn sleeper() -> Child {
        Command::new("sleep").arg("60").spawn().unwrap()
    }

    #[test]
    fn only_the_first_and_the_last_window_count() {
        let (mut a, told) = apps(&["foot"]);
        a.opened(&app("foot", 0), 1);
        a.opened(&app("foot", 0), 1);
        a.opened(&app("foot", 0), 2);
        a.opened(&app("other", 0), 3);
        assert_eq!(news(&told), ["+foot"]);
        a.window_closed(1);
        a.window_closed(3);
        assert!(news(&told).is_empty());
        a.window_closed(2);
        assert_eq!(news(&told), ["-foot"]);
    }

    #[test]
    fn what_is_open_already_comes_as_one_list() {
        let (mut a, told) = apps(&["foot", "vlc"]);
        a.listing = Some(Vec::new());
        a.opened(&app("foot", 0), 1);
        a.opened(&app("foot", 0), 2);
        a.opened(&app("vlc", 0), 3);
        a.window_closed(3);
        a.listed();
        a.listed();
        a.opened(&app("vlc", 0), 4);
        assert_eq!(news(&told), [r#"Listed(["foot"])"#, "+vlc"]);
    }

    #[test]
    fn a_process_counts_until_it_exits() {
        let (mut a, told) = apps(&["writer", "calc"]);
        let mut child = sleeper();
        let pid = child.id();
        a.opened(&app("writer", pid), 1);
        a.opened(&app("writer", pid), 2);
        a.opened(&app("calc", pid), 3);
        assert_eq!(news(&told), ["+writer", "+calc"]);
        a.window_closed(1);
        a.window_closed(3);
        assert!(news(&told).is_empty(), "still running without a window");

        child.kill().unwrap();
        child.wait().unwrap();
        let mut events = Vec::with_capacity(8);
        let ready = rustix::buffer::spare_capacity(&mut events);
        epoll::wait(&*a.epoll, ready, None).unwrap();
        for event in events {
            a.exited(event.data.u64() - FIRST_PROCESS);
        }
        let mut closed = news(&told);
        closed.sort();
        assert_eq!(closed, ["-calc", "-writer"]);
        assert!(a.open.is_empty());
    }

    #[test]
    fn the_same_application_in_front_is_reported_once() {
        let (mut a, told) = apps(&[]);
        a.front(Some(app("foot", 0)));
        a.front(Some(app("foot", 0)));
        a.front(None);
        a.front(None);
        assert_eq!(told.try_iter().count(), 2);
    }
}
