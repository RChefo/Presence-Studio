//! Wayland: windows through `wlr-foreign-toplevel-management`, idle time through
//! `ext-idle-notify`. Compositors without the first keep that knowledge to themselves.

use super::{monitor::Apps, session};
use crate::AppWindow;
use rustix::fd::{AsFd, BorrowedFd};
use std::{io, mem};
use wayland_client::{
    Connection, Dispatch, EventQueue, Proxy, QueueHandle,
    backend::WaylandError,
    event_created_child,
    globals::{GlobalList, GlobalListContents, registry_queue_init},
    protocol::{
        wl_registry::{self, WlRegistry},
        wl_seat::{self, WlSeat},
    },
};
use wayland_protocols::ext::idle_notify::v1::client::{
    ext_idle_notification_v1::{self, ExtIdleNotificationV1},
    ext_idle_notifier_v1::{self, ExtIdleNotifierV1},
};
use wayland_protocols_wlr::foreign_toplevel::v1::client::{
    zwlr_foreign_toplevel_handle_v1::{self as handle, ZwlrForeignToplevelHandleV1},
    zwlr_foreign_toplevel_manager_v1::{self as manager, ZwlrForeignToplevelManagerV1},
};

pub struct Wayland {
    conn: Connection,
    queue: EventQueue<State>,
    globals: GlobalList,
    state: State,
}

#[derive(Default)]
struct State {
    /// Only bound while detection is on.
    manager: Option<ZwlrForeignToplevelManagerV1>,
    windows: Vec<Toplevel>,
    count: u64,
    /// Something other than a title changed.
    changed: bool,
}

struct Toplevel {
    handle: ZwlrForeignToplevelHandleV1,
    number: u64,
    key: String,
    active: bool,
    /// The first description is complete.
    ready: bool,
    closed: bool,
    /// Key under which the opening was reported.
    told: Option<String>,
}

impl Toplevel {
    fn app(&self) -> Option<AppWindow> {
        (!self.key.is_empty()).then(|| AppWindow {
            key: self.key.clone(),
            path: String::new(),
            pid: 0,
        })
    }
}

impl AsFd for Wayland {
    fn as_fd(&self) -> BorrowedFd<'_> {
        self.conn.as_fd()
    }
}

fn lost(e: impl std::error::Error + Send + Sync + 'static) -> io::Error {
    io::Error::new(io::ErrorKind::ConnectionAborted, e)
}

impl Wayland {
    pub fn connect() -> Option<Self> {
        let conn = Connection::connect_to_env().ok()?;
        let (globals, queue) = registry_queue_init::<State>(&conn).ok()?;
        Some(Self {
            conn,
            queue,
            globals,
            state: State::default(),
        })
    }

    pub fn lists_windows(&self) -> bool {
        let name = ZwlrForeignToplevelManagerV1::interface().name;
        let offers =
            |all: &[wayland_client::globals::Global]| all.iter().any(|g| g.interface == name);
        self.globals.contents().with_list(offers)
    }

    /// Ask the compositor to report when the user goes away and when they are back.
    pub fn follow_idle(&mut self) -> bool {
        let q = self.queue.handle();
        let Ok(notifier) = self.globals.bind::<ExtIdleNotifierV1, _, _>(&q, 1..=2, ()) else {
            return false;
        };
        let Ok(seat) = self.globals.bind::<WlSeat, _, _>(&q, 1..=1, ()) else {
            return false;
        };
        // Watching a film is still time without input, so prefer the variant that says so.
        if notifier.version() >= 2 {
            notifier.get_input_idle_notification(session::AWAY_MS, &seat, &q, ());
        } else {
            notifier.get_idle_notification(session::AWAY_MS, &seat, &q, ());
        }
        self.queue.flush().is_ok()
    }

    /// Start or stop following windows. The compositor answers with every open window.
    pub fn watch(&mut self, on: bool) {
        if let Some(manager) = self.state.manager.take() {
            manager.stop();
        }
        for window in self.state.windows.drain(..) {
            window.handle.destroy();
        }
        if on {
            let q = self.queue.handle();
            self.state.manager = self.globals.bind(&q, 1..=3, ()).ok();
        }
    }

    pub fn dispatch(&mut self, apps: &mut Apps) -> io::Result<()> {
        // Events that were read earlier have to be handled before more can be read.
        self.queue.dispatch_pending(&mut self.state).map_err(lost)?;
        if let Some(ready) = self.queue.prepare_read() {
            match ready.read() {
                Err(WaylandError::Io(e)) if e.kind() != io::ErrorKind::WouldBlock => return Err(e),
                Err(e @ WaylandError::Protocol(_)) => return Err(lost(e)),
                _ => {}
            }
        }
        self.queue.dispatch_pending(&mut self.state).map_err(lost)?;
        if mem::take(&mut self.state.changed) {
            self.state.tell(apps);
        }
        match self.queue.flush() {
            Err(WaylandError::Io(e)) if e.kind() != io::ErrorKind::WouldBlock => Err(e),
            Err(e @ WaylandError::Protocol(_)) => Err(lost(e)),
            _ => Ok(()),
        }
    }

    /// Applications that have a window.
    pub fn apps(&mut self) -> Vec<AppWindow> {
        self.watch(true);
        let _ = self.queue.roundtrip(&mut self.state);
        let mut out: Vec<AppWindow> = Vec::new();
        for app in self.state.windows.iter().filter_map(Toplevel::app) {
            if !out.contains(&app) {
                out.push(app);
            }
        }
        out
    }
}

impl State {
    fn tell(&mut self, apps: &mut Apps) {
        for w in self.windows.iter_mut().filter(|w| w.ready) {
            if w.told.is_some() && (w.closed || w.told.as_ref() != Some(&w.key)) {
                apps.window_closed(w.number);
                w.told = None;
            }
            if !w.closed
                && w.told.is_none()
                && let Some(app) = w.app()
            {
                apps.opened(&app, w.number);
                w.told = Some(app.key);
            }
        }
        self.windows.retain(|w| {
            if w.closed {
                w.handle.destroy();
            }
            !w.closed
        });
        let front = self.windows.iter().find(|w| w.active && w.ready);
        apps.listed();
        apps.front(front.and_then(Toplevel::app));
    }
}

impl Dispatch<ZwlrForeignToplevelManagerV1, ()> for State {
    fn event(
        state: &mut Self,
        manager: &ZwlrForeignToplevelManagerV1,
        event: manager::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        let manager::Event::Toplevel { toplevel } = event else {
            return;
        };
        // Detection may have been switched off while this was on its way.
        if state.manager.as_ref() != Some(manager) {
            return toplevel.destroy();
        }
        state.count += 1;
        state.windows.push(Toplevel {
            handle: toplevel,
            number: state.count,
            key: String::new(),
            active: false,
            ready: false,
            closed: false,
            told: None,
        });
    }

    event_created_child!(State, ZwlrForeignToplevelManagerV1, [
        manager::EVT_TOPLEVEL_OPCODE => (ZwlrForeignToplevelHandleV1, ()),
    ]);
}

impl Dispatch<ZwlrForeignToplevelHandleV1, ()> for State {
    fn event(
        state: &mut Self,
        handle: &ZwlrForeignToplevelHandleV1,
        event: handle::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        let Some(w) = state.windows.iter_mut().find(|w| w.handle == *handle) else {
            return;
        };
        match event {
            handle::Event::AppId { app_id } => {
                w.key = app_id.trim().to_lowercase();
                state.changed |= w.ready;
            }
            handle::Event::State { state: flags } => {
                let activated = (handle::State::Activated as u32).to_ne_bytes();
                w.active = flags.chunks_exact(4).any(|f| f == activated);
                state.changed |= w.ready;
            }
            handle::Event::Done if !w.ready => {
                w.ready = true;
                state.changed = true;
            }
            handle::Event::Closed => {
                w.closed = true;
                state.changed = true;
            }
            _ => {}
        }
    }
}

impl Dispatch<ExtIdleNotificationV1, ()> for State {
    fn event(
        _: &mut Self,
        _: &ExtIdleNotificationV1,
        event: ext_idle_notification_v1::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        match event {
            ext_idle_notification_v1::Event::Idled => session::away(session::AWAY_MS.into()),
            ext_idle_notification_v1::Event::Resumed => session::back(),
            _ => {}
        }
    }
}

/// These have no events that matter here.
macro_rules! ignore {
    ($($proxy:ty, $data:ty, $event:ty;)*) => {$(
        impl Dispatch<$proxy, $data> for State {
            fn event(_: &mut Self, _: &$proxy, _: $event, _: &$data, _: &Connection, _: &QueueHandle<Self>) {}
        }
    )*};
}
ignore! {
    WlRegistry, GlobalListContents, wl_registry::Event;
    WlSeat, (), wl_seat::Event;
    ExtIdleNotifierV1, (), ext_idle_notifier_v1::Event;
}
