//! What the system's media controls show (GSMTC). Everything lives on one thread that sleeps
//! until Windows reports a change, and that only exists while media is switched on.

use crate::shell::{Emit, MediaInfo, OsEvent};
use std::{
    sync::mpsc::{Receiver, Sender, channel},
    thread,
};
use windows::{
    Foundation::TypedEventHandler,
    Media::Control::{
        GlobalSystemMediaTransportControlsSession as Session,
        GlobalSystemMediaTransportControlsSessionManager as Manager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
    },
    core::Result,
};

/// 100 ns intervals between 1601 and 1970.
const EPOCH_1601: i64 = super::EPOCH_1601;

enum Change {
    /// Another player is in charge.
    Player,
    /// The same player changed its track, state or position.
    Content,
    Stop,
}

pub struct Media(Sender<Change>);

impl Media {
    pub fn start(emit: Emit) -> Option<Self> {
        let (tell, changes) = channel();
        let events = tell.clone();
        // The first WinRT call creates the process-wide apartment. It is never torn down, because
        // the `windows` crate keeps pointers into it for the next start.
        let body = move || drop(follow(&emit, events, &changes));
        thread::Builder::new()
            .name("media".into())
            .stack_size(256 * 1024)
            .spawn(body)
            .ok()?;
        Some(Self(tell))
    }
}

impl Drop for Media {
    fn drop(&mut self) {
        let _ = self.0.send(Change::Stop);
    }
}

fn follow(emit: &Emit, events: Sender<Change>, changes: &Receiver<Change>) -> Result<()> {
    let manager = Manager::RequestAsync()?.join()?;
    let e = events.clone();
    let token = manager.CurrentSessionChanged(&TypedEventHandler::new(move |_, _| {
        let _ = e.send(Change::Player);
        Ok(())
    }))?;
    let mut player = Player::current(&manager, &events);
    let mut told: Option<MediaInfo> = None;
    loop {
        let info = player.as_ref().and_then(Player::read);
        let news = match (&info, &told) {
            (Some(new), Some(old)) => !new.repeats(old),
            (new, old) => new.is_some() || old.is_some(),
        };
        if news {
            told = info.clone();
            emit(OsEvent::Media(info));
        }
        // Players report one track change as several events.
        let mut next = changes.recv().unwrap_or(Change::Stop);
        while let Ok(more) = changes.try_recv() {
            if !matches!(next, Change::Stop) && !matches!(more, Change::Content) {
                next = more;
            }
        }
        match next {
            Change::Content => {}
            Change::Player => player = Player::current(&manager, &events),
            Change::Stop => break,
        }
    }
    manager.RemoveCurrentSessionChanged(token)
}

struct Player {
    session: Session,
    app: String,
    tokens: [Option<i64>; 3],
}

impl Player {
    /// The player that Windows' own media controls act on.
    fn current(manager: &Manager, events: &Sender<Change>) -> Option<Self> {
        let session = manager.GetCurrentSession().ok()?;
        let app = session
            .SourceAppUserModelId()
            .map(|id| app_key(&id.to_string()))
            .unwrap_or_default();
        // The handlers have different types but do the same.
        macro_rules! on_change {
            ($event:ident) => {{
                let e = events.clone();
                let handler = TypedEventHandler::new(move |_, _| {
                    let _ = e.send(Change::Content);
                    Ok(())
                });
                session.$event(&handler).ok()
            }};
        }
        let tokens = [
            on_change!(MediaPropertiesChanged),
            on_change!(PlaybackInfoChanged),
            on_change!(TimelinePropertiesChanged),
        ];
        Some(Self {
            session,
            app,
            tokens,
        })
    }

    fn read(&self) -> Option<MediaInfo> {
        let media = self
            .session
            .TryGetMediaPropertiesAsync()
            .ok()?
            .join()
            .ok()?;
        let text = |t: Result<windows::core::HSTRING>| t.map(|t| t.to_string()).unwrap_or_default();
        let title = text(media.Title());
        if title.trim().is_empty() {
            return None;
        }
        let playback = self.session.GetPlaybackInfo().ok();
        let playing =
            playback.as_ref().and_then(|p| p.PlaybackStatus().ok()) == Some(Status::Playing);
        let rate = playback
            .and_then(|p| p.PlaybackRate().ok()?.Value().ok())
            .unwrap_or(1.0);
        let (start_ms, end_ms) = if playing {
            self.times(rate).unwrap_or_default()
        } else {
            (None, None)
        };
        Some(MediaInfo {
            title,
            artist: text(media.Artist()),
            album: text(media.AlbumTitle()),
            app: self.app.clone(),
            playing,
            start_ms,
            end_ms,
        })
    }

    fn times(&self, rate: f64) -> Result<(Option<i64>, Option<i64>)> {
        let line = self.session.GetTimelineProperties()?;
        // The position belongs to the moment of the update, not to now.
        let updated = line.LastUpdatedTime()?.UniversalTime - EPOCH_1601;
        let length = line.EndTime()?.Duration - line.StartTime()?.Duration;
        if updated <= 0 || length <= 0 {
            return Ok((None, None)); // never reported by this player
        }
        let position = line.Position()?.Duration - line.StartTime()?.Duration;
        let rate = if rate > 0.0 { rate } else { 1.0 };
        let start = updated - (position as f64 / rate) as i64;
        let end = updated + ((length - position) as f64 / rate) as i64;
        Ok((Some(start / 10_000), Some(end / 10_000)))
    }
}

impl Drop for Player {
    fn drop(&mut self) {
        let [media, playback, timeline] = self.tokens;
        media.map(|t| self.session.RemoveMediaPropertiesChanged(t));
        playback.map(|t| self.session.RemovePlaybackInfoChanged(t));
        timeline.map(|t| self.session.RemoveTimelinePropertiesChanged(t));
    }
}

/// Turn the identifier of a media session into an executable name, as far as it reveals one:
/// `Spotify.exe`, `Chrome`, `{1AC14E77-…}\wmplayer.exe` or
/// `SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify`.
fn app_key(id: &str) -> String {
    let id = id.to_lowercase();
    let name = match id.split_once('!') {
        // Most packages call their only application `App`, which says nothing.
        Some((package, "app")) => package
            .split('_')
            .next()
            .and_then(|p| p.rsplit('.').next())
            .unwrap_or(package),
        Some((_, app)) => app.rsplit('.').next().unwrap_or(app),
        None => id.rsplit('\\').next().unwrap_or(&id),
    };
    match name {
        "" => String::new(),
        // Firefox registers itself under a number made from its folder.
        n if n.split(';').next().is_some_and(is_number) => "firefox.exe".into(),
        // The Media Player of Windows 11 kept the name of its predecessor.
        "zunemusic" => "microsoft.media.player.exe".into(),
        n if n.ends_with(".exe") => n.into(),
        n => format!("{n}.exe"),
    }
}

fn is_number(id: &str) -> bool {
    id.len() == 16 && id.chars().all(|c| c.is_ascii_hexdigit())
}

#[cfg(test)]
mod tests {
    use super::app_key;

    #[test]
    fn session_identifiers_become_executable_names() {
        for (id, want) in [
            ("Spotify.exe", "spotify.exe"),
            ("Chrome", "chrome.exe"),
            (
                "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify",
                "spotify.exe",
            ),
            (
                "Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic",
                "microsoft.media.player.exe",
            ),
            (
                "AppleInc.AppleMusicWin_nzyj5cx40ttqa!App",
                "applemusicwin.exe",
            ),
            (
                r"{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\wmplayer.exe",
                "wmplayer.exe",
            ),
            ("308046B0AF4A39CB", "firefox.exe"),
            ("", ""),
        ] {
            assert_eq!(app_key(id), want, "{id}");
        }
    }
}
