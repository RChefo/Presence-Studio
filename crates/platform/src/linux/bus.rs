//! D-Bus: the lock and sleep reports of logind, and GNOME's idle monitor. One thread that waits
//! for signals. zbus is there anyway, because the tray speaks D-Bus.

use super::session;
use crate::shell::{Emit, OsEvent};
use futures_lite::{
    StreamExt,
    future::{or, zip},
};
use std::{collections::HashMap, sync::atomic::Ordering::Relaxed, thread, time::Duration};
use zbus::{
    Connection, MatchRule, MessageStream, Result,
    connection::Builder,
    message::Type,
    zvariant::{OwnedObjectPath, OwnedValue},
};

pub const PROPERTIES: &str = "org.freedesktop.DBus.Properties";
pub const DBUS: &str = "org.freedesktop.DBus";
const LOGIN: &str = "org.freedesktop.login1";
const MANAGER: &str = "org.freedesktop.login1.Manager";
const SESSION: &str = "org.freedesktop.login1.Session";
const MUTTER: &str = "org.gnome.Mutter.IdleMonitor";

/// Changed properties: interface, new values, names without a value.
pub type Changed = (String, HashMap<String, OwnedValue>, Vec<String>);

/// Connect and run `body` on the calling thread, without a thread of zbus' own.
pub async fn with<T>(
    builder: Result<Builder<'_>>,
    body: impl AsyncFnOnce(&Connection) -> Result<T>,
) -> Result<T> {
    let builder = builder?.internal_executor(false);
    let conn = builder
        .method_timeout(Duration::from_secs(5))
        .build()
        .await?;
    let drive = async {
        loop {
            conn.executor().tick().await;
        }
    };
    let result = or(body(&conn), drive).await;
    // Streams that ended leave tasks behind, which hold on to the connection. They finish once it
    // is closed. Without this it would stay open for ever.
    let _ = conn.clone().close().await;
    while !conn.executor().is_empty() {
        conn.executor().tick().await;
    }
    result
}

/// Signals of one kind. `path` and `first` (the first argument) narrow it down.
pub async fn signals(
    bus: &Connection,
    path: Option<&str>,
    (interface, member): (&str, &str),
    first: Option<&str>,
) -> Result<MessageStream> {
    let rule = MatchRule::builder().msg_type(Type::Signal);
    let mut rule = rule.interface(interface)?.member(member)?;
    if let Some(path) = path {
        rule = rule.path(path)?;
    }
    if let Some(first) = first {
        rule = rule.add_arg(first)?;
    }
    MessageStream::for_match_rule(rule.build(), bus, None).await
}

pub async fn property(
    bus: &Connection,
    (name, path): (&str, &str),
    which: (&str, &str),
) -> Result<OwnedValue> {
    let answer = bus.call_method(Some(name), path, Some(PROPERTIES), "Get", &which);
    answer.await?.body().deserialize()
}

pub struct Found {
    /// There is a session bus. Players publish there what they play.
    pub session: bool,
    /// Something shows tray icons.
    pub tray: bool,
}

/// Look at the session bus once.
pub fn look() -> Found {
    let ask = with(Builder::session(), async |bus| {
        let watcher = "org.kde.StatusNotifierWatcher";
        let path = "/org/freedesktop/DBus";
        let answer = bus.call_method(Some(DBUS), path, Some(DBUS), "NameHasOwner", &watcher);
        answer.await?.body().deserialize::<bool>()
    });
    let answer = zbus::block_on(ask);
    Found {
        session: answer.is_ok(),
        tray: answer.unwrap_or(false),
    }
}

pub fn start(emit: Emit) {
    let has_idle = session::IDLE.load(Relaxed);
    let body = move || {
        let logind = with(Builder::system(), async |bus| {
            Ok(zip(sleep(bus, &emit), lock(bus, &emit)).await)
        });
        let idle = async {
            if !has_idle {
                let _ = with(Builder::session(), gnome_idle).await;
            }
        };
        let _ = zbus::block_on(zip(logind, idle));
    };
    let thread = thread::Builder::new().name("bus".into());
    let _ = thread.stack_size(512 * 1024).spawn(body);
}

async fn sleep(bus: &Connection, emit: &Emit) -> Result<()> {
    let mut news = signals(bus, None, (MANAGER, "PrepareForSleep"), None).await?;
    while let Some(message) = news.next().await {
        let going: bool = message?.body().deserialize()?;
        if !going {
            emit(OsEvent::Resumed);
        }
    }
    Ok(())
}

/// Lock screens can tell logind about themselves. One that does not looks like one that is never
/// used, so elsewhere than on these two it only counts as supported once it was seen.
fn known_to_tell() -> bool {
    let desktop = std::env::var("XDG_CURRENT_DESKTOP").unwrap_or_default();
    desktop.split(':').any(|d| ["GNOME", "KDE"].contains(&d))
}

async fn lock(bus: &Connection, emit: &Emit) -> Result<()> {
    let path = own_session(bus).await?;
    let mut news = signals(
        bus,
        Some(&path),
        (PROPERTIES, "PropertiesChanged"),
        Some(SESSION),
    )
    .await?;
    let mut was = false;
    let mut now = property(bus, (LOGIN, &path), (SESSION, "LockedHint"))
        .await
        .ok();
    session::LOCK.store(now.is_some() && known_to_tell(), Relaxed);
    loop {
        let locked = now.and_then(|v| bool::try_from(v).ok()).unwrap_or(was);
        if locked != was {
            was = locked;
            session::LOCK.store(true, Relaxed);
            emit(OsEvent::Locked(locked));
        }
        let Some(message) = news.next().await else {
            return Ok(());
        };
        let (_, mut changed, _): Changed = message?.body().deserialize()?;
        now = changed.remove("LockedHint");
    }
}

/// The graphical session of this user. The engine itself may run outside of it, as a service.
async fn own_session(bus: &Connection) -> Result<OwnedObjectPath> {
    async fn ask(bus: &Connection, method: &str, of: u32) -> Result<OwnedObjectPath> {
        let path = "/org/freedesktop/login1";
        let answer = bus.call_method(Some(LOGIN), path, Some(MANAGER), method, &of);
        answer.await?.body().deserialize()
    }
    if let Ok(user) = ask(bus, "GetUser", rustix::process::getuid().as_raw()).await {
        let which = ("org.freedesktop.login1.User", "Display");
        let display = property(bus, (LOGIN, &user), which).await?;
        if let Ok((id, path)) = <(String, OwnedObjectPath)>::try_from(display)
            && !id.is_empty()
        {
            return Ok(path);
        }
    }
    ask(bus, "GetSessionByPID", std::process::id()).await
}

/// GNOME has no Wayland protocol for idle time, but answers here.
async fn gnome_idle(bus: &Connection) -> Result<()> {
    let path = "/org/gnome/Mutter/IdleMonitor/Core";
    let mut fired = signals(bus, Some(path), (MUTTER, "WatchFired"), None).await?;
    let limit = u64::from(session::AWAY_MS);
    let away = bus.call_method(Some(MUTTER), path, Some(MUTTER), "AddIdleWatch", &limit);
    let away: u32 = away.await?.body().deserialize()?;
    session::IDLE.store(true, Relaxed);
    while let Some(message) = fired.next().await {
        let watch: u32 = message?.body().deserialize()?;
        if watch == away {
            session::away(limit as i64);
            // Unlike the first one, this watch ends when it fires.
            let back = bus.call_method(Some(MUTTER), path, Some(MUTTER), "AddUserActiveWatch", &());
            back.await?;
        } else {
            session::back();
        }
    }
    Ok(())
}
