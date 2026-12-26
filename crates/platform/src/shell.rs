use crate::{AppWindow, sys};
use std::sync::{
    Arc,
    mpsc::{Receiver, Sender, channel},
};
use tray_icon::{
    Icon, TrayIcon, TrayIconBuilder, TrayIconEvent,
    menu::{CheckMenuItem, IsMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu},
};

/// Something the operating system or the tray reported.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum OsEvent {
    /// The application in front changed. `None` when it cannot be identified.
    Foreground(Option<AppWindow>),
    /// The watched applications that are open. Sent once whenever detection starts or watches other
    /// applications; after that come [`Self::Opened`] and [`Self::Closed`].
    Listed(Vec<String>),
    /// A watched application opened or closed. Carries its key.
    Opened(String),
    Closed(String),
    Locked(bool),
    /// The computer woke up, or its clock changed.
    Resumed,
    /// The user is signing out. State has to be written now, followed by [`crate::finished`].
    Ending,
    /// A tray menu item was chosen.
    Menu(String),
    /// The tray icon was clicked.
    TrayClick,
    /// A global shortcut was pressed.
    Shortcut(String),
    /// What the system's media controls show. `None` when nothing is loaded. Only reported while
    /// [`Shell::set_media`] is on.
    Media(Option<MediaInfo>),
}

/// What a player publishes for the system's media controls.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct MediaInfo {
    pub title: String,
    pub artist: String,
    pub album: String,
    /// Key of the player, comparable to [`AppWindow::key`] where the system allows it.
    pub app: String,
    pub playing: bool,
    /// Unix time at which the current position would be zero. `None` while paused or unknown.
    pub start_ms: Option<i64>,
    pub end_ms: Option<i64>,
}

/// Players report positions with some jitter. Smaller moves are not worth an event.
#[cfg(any(windows, target_os = "linux"))]
const JITTER_MS: i64 = 1_500;

#[cfg(any(windows, target_os = "linux"))]
impl MediaInfo {
    /// Whether there is nothing new to tell compared to `old`.
    pub(crate) fn repeats(&self, old: &Self) -> bool {
        let near = |a: Option<i64>, b: Option<i64>| match (a, b) {
            (Some(a), Some(b)) => (a - b).abs() < JITTER_MS,
            _ => a == b,
        };
        let times = (old.start_ms, old.end_ms);
        near(self.start_ms, times.0)
            && near(self.end_ms, times.1)
            && Self {
                start_ms: times.0,
                end_ms: times.1,
                ..self.clone()
            } == *old
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum TrayState {
    /// Visible to others.
    Live,
    /// Connected, nothing shown.
    #[default]
    Quiet,
    Private,
    /// Discord is not available.
    Offline,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Item {
    Action {
        id: String,
        label: String,
        enabled: bool,
    },
    Check {
        id: String,
        label: String,
        on: bool,
    },
    Group {
        label: String,
        items: Vec<Item>,
    },
    Separator,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TrayModel {
    pub state: TrayState,
    pub tooltip: String,
    pub items: Vec<Item>,
}

type Task = Box<dyn FnOnce(&mut Shell) + Send>;

/// Runs work on the main thread from any other thread.
#[derive(Clone)]
pub struct Handle {
    tasks: Sender<Task>,
    waker: sys::LoopWaker,
}

impl Handle {
    pub fn post(&self, task: impl FnOnce(&mut Shell) + Send + 'static) {
        if self.tasks.send(Box::new(task)).is_ok() {
            self.waker.wake();
        }
    }
}

pub(crate) type Emit = Arc<dyn Fn(OsEvent) + Send + Sync>;

/// Native resources that live on the main thread.
pub struct Shell {
    monitor: sys::Monitor,
    tray: Option<TrayIcon>,
    shown: TrayModel,
    shortcuts: sys::Shortcuts,
    media: Option<sys::Media>,
    emit: Emit,
    quit: bool,
}

impl Shell {
    /// Show or update the tray icon. Unchanged models cost nothing.
    pub fn set_tray(
        &mut self,
        model: TrayModel,
        icons: impl Fn(TrayState) -> (Vec<u8>, u32, u32),
    ) -> Result<(), String> {
        if self.tray.is_some() && self.shown == model {
            return Ok(());
        }
        let text = |e: &dyn std::fmt::Display| e.to_string();
        let icon = || {
            let (rgba, w, h) = icons(model.state);
            Icon::from_rgba(rgba, w, h).map_err(|e| text(&e))
        };
        let menu = || build_menu(&model.items).map_err(|e| text(&e));
        match &self.tray {
            None => {
                let builder = TrayIconBuilder::new();
                // macOS recolours template icons to match the menu bar.
                #[cfg(target_os = "macos")]
                let builder = builder.with_icon_templated(icon()?);
                #[cfg(not(target_os = "macos"))]
                let builder = builder.with_icon(icon()?);
                let builder = builder
                    .with_tooltip(&model.tooltip)
                    .with_menu(Box::new(menu()?))
                    .with_menu_on_left_click(cfg!(target_os = "macos"));
                self.tray = Some(builder.build().map_err(|e| text(&e))?);
            }
            Some(tray) => {
                if self.shown.state != model.state {
                    #[cfg(target_os = "macos")]
                    tray.set_icon_templated(Some(icon()?))
                        .map_err(|e| text(&e))?;
                    #[cfg(not(target_os = "macos"))]
                    tray.set_icon(Some(icon()?)).map_err(|e| text(&e))?;
                }
                if self.shown.tooltip != model.tooltip {
                    tray.set_tooltip(Some(&model.tooltip))
                        .map_err(|e| text(&e))?;
                }
                if self.shown.items != model.items {
                    tray.set_menu(Some(Box::new(menu()?)));
                }
            }
        }
        self.shown = model;
        Ok(())
    }

    /// Replace all global shortcuts. Returns the identifiers that could not be registered,
    /// usually because another application owns the combination.
    pub fn set_shortcuts(&mut self, wanted: &[(String, String)]) -> Vec<String> {
        self.shortcuts.set(wanted)
    }

    /// Follow the system's media controls. While off, no thread, connection or subscription
    /// exists for it.
    pub fn set_media(&mut self, on: bool) {
        if on != self.media.is_some() {
            self.media = if on {
                sys::Media::start(self.emit.clone())
            } else {
                None
            };
        }
    }

    /// Turn application detection on or off. `watch` lists the keys whose opening and closing
    /// matters.
    pub fn set_detection(&mut self, on: bool, watch: Vec<String>) {
        self.monitor.set(on, watch);
    }

    pub fn quit(&mut self) {
        self.quit = true;
    }
}

fn build_menu(items: &[Item]) -> tray_icon::menu::Result<Menu> {
    let menu = Menu::new();
    for item in items {
        menu.append(&*build_item(item)?)?;
    }
    Ok(menu)
}

fn build_item(item: &Item) -> tray_icon::menu::Result<Box<dyn IsMenuItem>> {
    // `&` marks an access key in native menus, so names containing it have to be escaped.
    let label = |l: &str| l.replace('&', "&&");
    Ok(match item {
        Item::Action {
            id,
            label: l,
            enabled,
        } => Box::new(MenuItem::with_id(id.as_str(), label(l), *enabled, None)),
        Item::Check { id, label: l, on } => Box::new(CheckMenuItem::with_id(
            id.as_str(),
            label(l),
            true,
            *on,
            None,
        )),
        Item::Separator => Box::new(PredefinedMenuItem::separator()),
        Item::Group { label: l, items } => {
            let sub = Submenu::new(label(l), true);
            for i in items {
                sub.append(&*build_item(i)?)?;
            }
            Box::new(sub)
        }
    })
}

/// Run the native event loop on the current thread, which has to be the main thread.
/// Returns after [`Shell::quit`] or when the session ends.
pub fn run(
    emit: impl Fn(OsEvent) + Send + Sync + 'static,
    start: impl FnOnce(Handle),
) -> std::io::Result<()> {
    let emit: Emit = Arc::new(emit);
    let mut native = sys::Loop::new(emit.clone())?;
    let (tasks, inbox): (Sender<Task>, Receiver<Task>) = channel();

    let e = emit.clone();
    MenuEvent::set_event_handler(Some(Arc::new(move |m: MenuEvent| e(OsEvent::Menu(m.id.0)))));
    let e = emit.clone();
    TrayIconEvent::set_event_handler(Some(move |t| {
        use tray_icon::{MouseButton, MouseButtonState};
        if matches!(
            t,
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            }
        ) {
            e(OsEvent::TrayClick);
        }
    }));

    let mut shell = Shell {
        monitor: sys::Monitor::new(emit.clone(), &native),
        tray: None,
        shown: TrayModel::default(),
        shortcuts: sys::Shortcuts::new(emit.clone(), &native),
        media: None,
        emit,
        quit: false,
    };
    start(Handle {
        tasks,
        waker: native.waker(),
    });
    native.run(move || {
        while let Ok(task) = inbox.try_recv() {
            task(&mut shell);
        }
        shell.quit
    });
    Ok(())
}
