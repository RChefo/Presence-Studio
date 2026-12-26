//! What media players publish through MPRIS. One thread with its own bus connection, which only
//! exist while media is switched on.

use super::bus::{Changed, DBUS, PROPERTIES, property, signals, with};
use crate::shell::{Emit, MediaInfo, OsEvent};
use futures_lite::{StreamExt, future::or};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, PoisonError},
    thread,
};
use zbus::{Connection, Message, Result, connection::Builder, zvariant::OwnedValue};

const PREFIX: &str = "org.mpris.MediaPlayer2.";
const ROOT: &str = "org.mpris.MediaPlayer2";
const PLAYER: &str = "org.mpris.MediaPlayer2.Player";
const PATH: &str = "/org/mpris/MediaPlayer2";

#[derive(Default)]
struct Link {
    stopped: bool,
    bus: Option<Connection>,
}

pub struct Media(Arc<Mutex<Link>>);

impl Media {
    pub fn start(emit: Emit) -> Option<Self> {
        let link: Arc<Mutex<Link>> = Arc::default();
        let shared = link.clone();
        let body = move || {
            let follow = with(Builder::session(), async |bus| {
                {
                    let mut link = shared.lock().unwrap_or_else(PoisonError::into_inner);
                    if link.stopped {
                        return Ok(());
                    }
                    link.bus = Some(bus.clone());
                }
                Players::default().follow(bus, &emit).await
            });
            let _ = zbus::block_on(follow);
        };
        let thread = thread::Builder::new().name("media".into());
        thread.stack_size(512 * 1024).spawn(body).ok()?;
        Some(Self(link))
    }
}

impl Drop for Media {
    fn drop(&mut self) {
        let mut link = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        link.stopped = true;
        // Ends the streams, and with them the thread.
        if let Some(bus) = link.bus.take() {
            let _ = zbus::block_on(bus.close());
        }
    }
}

#[derive(Default)]
struct Players {
    list: Vec<Player>,
    told: Option<MediaInfo>,
}

struct Player {
    /// Connection of the player. Signals carry this instead of the name.
    owner: String,
    name: String,
    app: String,
    now: Option<MediaInfo>,
}

enum News {
    /// A player appeared, was replaced or left.
    Owner(Message),
    /// A player changed its track, state or position.
    Player(Message),
}

impl Players {
    async fn follow(mut self, bus: &Connection, emit: &Emit) -> Result<()> {
        let owners = signals(bus, None, (DBUS, "NameOwnerChanged"), None).await?;
        let changes = signals(
            bus,
            Some(PATH),
            (PROPERTIES, "PropertiesChanged"),
            Some(PLAYER),
        )
        .await?;
        let jumps = signals(bus, Some(PATH), (PLAYER, "Seeked"), None).await?;
        let mut owners = owners.map(|m| m.map(News::Owner));
        let mut players = changes.or(jumps).map(|m| m.map(News::Player));

        let path = "/org/freedesktop/DBus";
        let names = bus
            .call_method(Some(DBUS), path, Some(DBUS), "ListNames", &())
            .await?;
        for name in names.body().deserialize::<Vec<String>>()? {
            if name.starts_with(PREFIX) {
                let owner = bus.call_method(Some(DBUS), path, Some(DBUS), "GetNameOwner", &name);
                if let Ok(owner) = owner.await {
                    self.add(bus, name, owner.body().deserialize()?).await;
                }
            }
        }
        self.tell(emit);
        while let Some(news) = or(owners.next(), players.next()).await {
            match news? {
                News::Owner(m) => {
                    let (name, _, new): (String, String, String) = m.body().deserialize()?;
                    if !name.starts_with(PREFIX) {
                        continue;
                    }
                    self.list.retain(|p| p.name != name);
                    if !new.is_empty() {
                        self.add(bus, name, new).await;
                    }
                }
                News::Player(m) => {
                    if !matters(&m) {
                        continue;
                    }
                    let header = m.header();
                    let owner = header.sender().map(|s| s.as_str()).unwrap_or_default();
                    let Some(at) = self.list.iter().position(|p| p.owner == owner) else {
                        continue;
                    };
                    // The most recent one goes last.
                    let mut player = self.list.remove(at);
                    player.now = read(bus, &player.name, &player.app).await;
                    self.list.push(player);
                }
            }
            self.tell(emit);
        }
        Ok(())
    }

    async fn add(&mut self, bus: &Connection, name: String, owner: String) {
        // A helper that repeats whichever player was used last.
        if name == "org.mpris.MediaPlayer2.playerctld" {
            return;
        }
        let entry = property(bus, (&name, PATH), (ROOT, "DesktopEntry")).await;
        let entry = entry.ok().and_then(|v| String::try_from(v).ok());
        // Without an entry, the name on the bus: `vlc` or `chromium.instance1234`.
        let app = entry.filter(|e| !e.is_empty()).unwrap_or_else(|| {
            let short = name.trim_start_matches(PREFIX);
            short.split(".instance").next().unwrap_or(short).to_owned()
        });
        let app = app.to_lowercase();
        let now = read(bus, &name, &app).await;
        self.list.push(Player {
            owner,
            name,
            app,
            now,
        });
    }

    /// Report the player that plays, or else the one that was used last.
    fn tell(&mut self, emit: &Emit) {
        let all = || self.list.iter().rev().filter_map(|p| p.now.as_ref());
        let best = all().find(|i| i.playing).or_else(|| all().next()).cloned();
        let news = match (&best, &self.told) {
            (Some(new), Some(old)) => !new.repeats(old),
            (new, old) => new.is_some() || old.is_some(),
        };
        if news {
            self.told = best.clone();
            emit(OsEvent::Media(best));
        }
    }
}

/// Players also announce volume changes and which buttons work.
fn matters(message: &Message) -> bool {
    match message.body().deserialize::<Changed>() {
        Ok((_, changed, gone)) => ["Metadata", "PlaybackStatus", "Rate"]
            .iter()
            .any(|p| changed.contains_key(*p) || gone.iter().any(|g| g == p)),
        Err(_) => true, // a jump
    }
}

async fn read(bus: &Connection, name: &str, app: &str) -> Option<MediaInfo> {
    let all = bus
        .call_method(Some(name), PATH, Some(PROPERTIES), "GetAll", &PLAYER)
        .await;
    let all = all.ok()?.body().deserialize().ok()?;
    describe(all, app, crate::now().unix_ms)
}

fn describe(mut player: HashMap<String, OwnedValue>, app: &str, now_ms: i64) -> Option<MediaInfo> {
    let track = player.remove("Metadata")?;
    let mut track = HashMap::<String, OwnedValue>::try_from(track).ok()?;
    let title = text(track.remove("xesam:title"));
    if title.trim().is_empty() {
        return None;
    }
    let playing = text(player.remove("PlaybackStatus")) == "Playing";
    let rate = player.remove("Rate").and_then(|r| f64::try_from(r).ok());
    let rate = rate.filter(|r| *r > 0.0).unwrap_or(1.0);
    // Microseconds of the track in milliseconds of listening.
    let ms = |us: i64| (us as f64 / 1000.0 / rate) as i64;
    let start_ms = number(player.remove("Position"))
        .filter(|_| playing)
        .map(|p| now_ms - ms(p));
    let length = number(track.remove("mpris:length")).filter(|l| *l > 0);
    let end_ms = start_ms.zip(length).map(|(s, l)| s + ms(l));
    let artists = track.remove("xesam:artist");
    let artists = artists.and_then(|a| <Vec<String>>::try_from(a).ok());
    Some(MediaInfo {
        title,
        artist: artists.unwrap_or_default().join(", "),
        album: text(track.remove("xesam:album")),
        app: app.to_owned(),
        playing,
        start_ms,
        end_ms,
    })
}

fn text(value: Option<OwnedValue>) -> String {
    value
        .and_then(|v| String::try_from(v).ok())
        .unwrap_or_default()
}

/// Some players use an unsigned number where a signed one is required.
fn number(value: Option<OwnedValue>) -> Option<i64> {
    let value = value?;
    i64::try_from(&value)
        .ok()
        .or_else(|| i64::try_from(u64::try_from(&value).ok()?).ok())
}

#[cfg(test)]
mod tests {
    use super::*;
    use zbus::zvariant::Value;

    fn player(
        status: &str,
        extra: &[(&'static str, Value<'static>)],
    ) -> HashMap<String, OwnedValue> {
        let own = |v: Value<'static>| v.try_to_owned().unwrap();
        let track = HashMap::from([
            ("xesam:title", Value::from("Weightless")),
            ("xesam:artist", Value::from(vec!["A", "B"])),
            ("mpris:length", Value::from(480_000_000u64)),
        ]);
        let mut all = HashMap::from([
            (
                "PlaybackStatus".to_owned(),
                own(Value::from(status.to_owned())),
            ),
            ("Metadata".to_owned(), own(Value::from(track))),
            ("Position".to_owned(), own(Value::from(60_000_000i64))),
        ]);
        all.extend(
            extra
                .iter()
                .map(|(k, v)| ((*k).to_owned(), own(v.try_clone().unwrap()))),
        );
        all
    }

    #[test]
    fn a_player_is_described() {
        let i = describe(player("Playing", &[]), "vlc", 1_000_000).unwrap();
        assert_eq!(
            (i.title.as_str(), i.artist.as_str(), i.album.as_str()),
            ("Weightless", "A, B", "")
        );
        assert_eq!(
            (i.playing, i.start_ms, i.end_ms),
            (true, Some(940_000), Some(1_420_000))
        );
        let paused = describe(player("Paused", &[]), "vlc", 1_000_000).unwrap();
        assert_eq!(
            (paused.playing, paused.start_ms, paused.end_ms),
            (false, None, None)
        );
    }

    #[test]
    fn double_speed_halves_the_time_left() {
        let i = describe(
            player("Playing", &[("Rate", Value::from(2.0))]),
            "vlc",
            1_000_000,
        )
        .unwrap();
        assert_eq!((i.start_ms, i.end_ms), (Some(970_000), Some(1_210_000)));
    }

    #[test]
    fn a_player_without_a_title_shows_nothing() {
        let empty = HashMap::<&str, Value<'static>>::new();
        assert!(
            describe(
                player("Playing", &[("Metadata", Value::from(empty))]),
                "vlc",
                0
            )
            .is_none()
        );
        assert!(describe(HashMap::new(), "vlc", 0).is_none());
    }
}
