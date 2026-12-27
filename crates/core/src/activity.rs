use crate::{
    time::{DAY_MINUTES, MINUTE_MS, Now, format_minutes},
    vars::{self, Values, Var},
};
use serde::{Deserialize, Serialize};

/// Discord's limits for local activity updates, in UTF-16 code units. One value outside them makes
/// Discord refuse the whole update. Sources: `docs/research/discord.md`.
pub mod limits {
    pub const TEXT_MIN: usize = 2;
    pub const TEXT_MAX: usize = 128;
    pub const BUTTONS: usize = 2;
    pub const BUTTON_LABEL: usize = 32;
    pub const BUTTON_URL: usize = 512;
    pub const FIELD_URL: usize = 256;
    pub const IMAGE: usize = 300;
}

/// The activity types Discord accepts from a local application.
/// Streaming (1) and Custom (4) are refused by the client, so they are not representable.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub enum ActivityKind {
    #[default]
    Playing,
    Listening,
    Watching,
    Competing,
}

impl ActivityKind {
    pub fn code(self) -> u8 {
        match self {
            Self::Playing => 0,
            Self::Listening => 2,
            Self::Watching => 3,
            Self::Competing => 5,
        }
    }
}

/// Which text the member list shows after "Playing", "Listening to" and so on.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub enum StatusDisplay {
    #[default]
    Name,
    State,
    Details,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase", default)]
pub struct Image {
    /// An asset key of the Discord application, or an `https://` address.
    pub src: String,
    pub text: String,
    pub url: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase", default)]
pub struct Button {
    pub label: String,
    pub url: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct Party {
    pub size: u32,
    pub max: u32,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Timer {
    #[default]
    None,
    /// Counts up from the moment the profile became active.
    Elapsed,
    /// Counts up from local midnight, which reads as the time of day.
    Clock,
    /// Counts down from the moment the profile became active.
    Countdown { minutes: u32 },
    /// Counts down to the next time the local clock shows this minute of the day.
    Until { minute: u16 },
    /// Follows the track or video reported by an integration.
    Playback,
    /// Fixed moments, in Unix milliseconds.
    Custom {
        #[cfg_attr(feature = "ts", ts(type = "number | null"))]
        start: Option<i64>,
        #[cfg_attr(feature = "ts", ts(type = "number | null"))]
        end: Option<i64>,
    },
}

/// A picture that is still only on the user's computer. The window uploads it before the profile is
/// saved, so it can be in a draft. It means nothing to Discord and is never sent.
pub const LOCAL_PICTURE: &str = "local:";

/// An activity as the user writes it. Text fields may contain variables.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase", default)]
pub struct Activity {
    /// Own Discord application. Empty uses the one from settings.
    pub app_id: String,
    pub kind: ActivityKind,
    /// Empty shows the name of the Discord application, or of Presence Studio for the shared one.
    pub name: String,
    pub details: String,
    pub details_url: String,
    pub state: String,
    pub state_url: String,
    pub display: StatusDisplay,
    pub large: Image,
    pub small: Image,
    pub buttons: Vec<Button>,
    pub timer: Timer,
    pub party: Option<Party>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase", default)]
pub struct RenderedImage {
    pub src: String,
    pub text: Option<String>,
    pub url: Option<String>,
}

/// An activity with every variable filled in, exactly as it will be sent.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase", default)]
pub struct Rendered {
    pub app_id: String,
    pub kind: ActivityKind,
    pub name: Option<String>,
    pub details: Option<String>,
    pub details_url: Option<String>,
    pub state: Option<String>,
    pub state_url: Option<String>,
    pub display: StatusDisplay,
    pub large: Option<RenderedImage>,
    pub small: Option<RenderedImage>,
    pub buttons: Vec<Button>,
    #[cfg_attr(feature = "ts", ts(type = "number | null"))]
    pub start_ms: Option<i64>,
    #[cfg_attr(feature = "ts", ts(type = "number | null"))]
    pub end_ms: Option<i64>,
    pub party: Option<Party>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub enum Severity {
    /// Discord would refuse or cut the value.
    Error,
    /// Accepted, with a result the user may not expect.
    Warning,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub enum IssueCode {
    TooShort,
    TooLong,
    UnknownVariable,
    BadUrl,
    MissingLabel,
    MissingUrl,
    TooManyButtons,
    BadParty,
    BadTimer,
    BadAppId,
    /// A link needs text to attach to.
    LinkWithoutText,
    /// A small image is only drawn on top of a large one.
    SmallWithoutLarge,
}

/// A problem with one field. `code` is stable and is what the interface translates.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct Issue {
    pub field: String,
    pub code: IssueCode,
    pub severity: Severity,
    /// Variable names or limits that belong in the message.
    pub detail: String,
}

/// Position in a track or video, reported by an integration.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Playback {
    pub start_ms: Option<i64>,
    pub end_ms: Option<i64>,
}

/// Everything rendering depends on besides the activity itself.
#[derive(Clone, Copy, Debug)]
pub struct RenderInput<'a> {
    pub now: Now,
    /// When the profile became active.
    pub since_ms: i64,
    pub playback: Playback,
    pub values: &'a Values,
    pub fallbacks: &'a Values,
}

/// The year 2100. Anything beyond is a mistake or an attack, not a timer.
const LATEST_MS: i64 = 4_102_444_800_000;

/// Length as Discord counts it.
pub fn units(s: &str) -> usize {
    s.encode_utf16().count()
}

pub fn is_https(url: &str) -> bool {
    has_scheme(url, &["https://"])
}

pub fn is_web(url: &str) -> bool {
    has_scheme(url, &["https://", "http://"])
}

fn has_scheme(url: &str, schemes: &[&str]) -> bool {
    schemes.iter().any(|s| {
        url.get(..s.len())
            .is_some_and(|head| head.eq_ignore_ascii_case(s))
            && is_address(&url[s.len()..])
    })
}

/// The part after `https://`. Discord refuses the whole activity because of one bad address, so
/// this is strict: a plain host, a real port and nothing that an address has to escape.
fn is_address(rest: &str) -> bool {
    let bad = |c: char| c.is_whitespace() || c.is_control() || "{}|<>\"\\^`".contains(c);
    let escaped = rest
        .split('%')
        .skip(1)
        .all(|p| p.len() >= 2 && p.bytes().take(2).all(|b| b.is_ascii_hexdigit()));
    if rest.contains(bad) || !escaped {
        return false;
    }
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    let (host, port) = match authority.strip_prefix('[') {
        Some(v6) => match v6.split_once(']') {
            Some((host, port)) if host.parse::<std::net::Ipv6Addr>().is_ok() => ("v6", port),
            _ => return false,
        },
        None => authority.split_at(authority.find(':').unwrap_or(authority.len())),
    };
    let port_ok = match port.strip_prefix(':') {
        Some(p) => p.bytes().all(|b| b.is_ascii_digit()) && p.parse::<u16>().is_ok_and(|p| p > 0),
        None => port.is_empty(),
    };
    let host_ok = host.trim_end_matches('.').split('.').all(|part| {
        !part.is_empty()
            && part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    });
    host_ok && port_ok
}

/// Cut to Discord's limit, marking the cut. Values from integrations can be any length.
fn clip(text: String) -> String {
    if units(&text) <= limits::TEXT_MAX {
        return text;
    }
    let mut used = 1; // the ellipsis
    let cut: String = text
        .chars()
        .take_while(|c| {
            used += c.len_utf16();
            used <= limits::TEXT_MAX
        })
        .collect();
    format!("{}…", cut.trim_end())
}

/// Discord refuses one-character texts, so pad them with an invisible character.
fn pad(text: String) -> String {
    if units(&text) < limits::TEXT_MIN {
        text + "\u{200b}"
    } else {
        text
    }
}

/// Discord accepts ASCII addresses only. Everything after the host can be percent-encoded.
fn encode_url(url: &str) -> String {
    let mut out = String::with_capacity(url.len());
    for b in url.bytes() {
        if b.is_ascii() {
            out.push(b.into())
        } else {
            out.push_str(&format!("%{b:02X}"))
        }
    }
    out
}

fn link(url: &str, max: usize) -> Option<String> {
    let url = url.trim();
    let encoded = is_web(url).then(|| encode_url(url))?;
    (units(&encoded) <= max).then_some(encoded)
}

/// Renders text fields and remembers which variables had no value.
struct Texts<'a> {
    values: Values,
    fallbacks: &'a Values,
    missing: Vec<Var>,
}

impl Texts<'_> {
    fn text(&mut self, template: &str) -> Option<String> {
        let (out, missing) = vars::render(template, &self.values, self.fallbacks);
        for v in missing {
            if !self.missing.contains(&v) {
                self.missing.push(v);
            }
        }
        out.map(clip)
    }

    fn image(&mut self, image: &Image) -> Option<RenderedImage> {
        let src = image.src.trim();
        let usable = !src.is_empty()
            && units(&encode_url(src)) <= limits::IMAGE
            && (!src.contains("://") || is_https(src));
        usable.then(|| RenderedImage {
            src: encode_url(src),
            text: self.text(&image.text).map(pad),
            url: link(&image.url, limits::FIELD_URL),
        })
    }
}

impl Activity {
    fn text_fields(&self) -> [(&'static str, &str); 5] {
        [
            ("name", &self.name),
            ("details", &self.details),
            ("state", &self.state),
            ("large.text", &self.large.text),
            ("small.text", &self.small.text),
        ]
    }

    /// Variables used by any field that is sent.
    pub fn variables(&self) -> Vec<Var> {
        let mut out = Vec::new();
        for (_, text) in self.text_fields() {
            for v in vars::references(text).0 {
                if !out.contains(&v) {
                    out.push(v);
                }
            }
        }
        out
    }

    /// Resolve the timer into start and end moments. A timer that has run out is gone: without its
    /// end, Discord would show the start as a clock that keeps running.
    fn window(&self, input: &RenderInput<'_>) -> (Option<i64>, Option<i64>) {
        let real = |t: Option<i64>| t.filter(|t| (1..=LATEST_MS).contains(t));
        let (start, end) = self.timer_window(input);
        let (start, end) = (real(start), real(end));
        match end {
            Some(e) if e <= input.now.unix_ms || start.is_some_and(|s| e <= s) => (None, None),
            _ => (start, end),
        }
    }

    fn timer_window(&self, input: &RenderInput<'_>) -> (Option<i64>, Option<i64>) {
        match self.timer {
            Timer::None => (None, None),
            Timer::Elapsed => (Some(input.since_ms), None),
            Timer::Clock => (Some(input.now.midnight_ms()), None),
            Timer::Countdown { minutes } => (
                Some(input.since_ms),
                Some(input.since_ms + i64::from(minutes) * MINUTE_MS),
            ),
            Timer::Until { minute } => {
                let next = input.now.next_minute_ms(minute);
                let last = next - i64::from(DAY_MINUTES) * MINUTE_MS;
                // The moment has come while the profile was shown, so it is over for today.
                let over = input.since_ms < last && last >= input.now.midnight_ms();
                (None, Some(if over { last } else { next }))
            }
            Timer::Playback => (input.playback.start_ms, input.playback.end_ms),
            Timer::Custom { start, end } => (start, end),
        }
    }

    /// Fill in the variables and drop everything Discord would refuse.
    /// Returns the variables that had no value, so the interface can explain gaps.
    pub fn render(&self, input: &RenderInput<'_>) -> (Rendered, Vec<Var>) {
        let (start_ms, end_ms) = self.window(input);
        let mut values = input.values.clone();
        if let Some(start) = start_ms.filter(|s| *s <= input.now.unix_ms) {
            values.insert(Var::Elapsed, format_minutes(input.now.unix_ms - start));
        }
        if let Some(end) = end_ms {
            values.insert(Var::Remaining, format_minutes(end - input.now.unix_ms));
        }

        let mut texts = Texts {
            values,
            fallbacks: input.fallbacks,
            missing: Vec::new(),
        };
        let name = texts.text(&self.name);
        let (details, state) = (
            texts.text(&self.details).map(pad),
            texts.text(&self.state).map(pad),
        );
        let (large, small) = (texts.image(&self.large), texts.image(&self.small));
        let buttons = self.buttons.iter().filter_map(|b| {
            let label = b.label.trim();
            let label_ok = !label.is_empty() && units(label) <= limits::BUTTON_LABEL;
            let url = link(&b.url, limits::BUTTON_URL)?;
            label_ok.then(|| Button {
                label: label.to_owned(),
                url,
            })
        });
        let rendered = Rendered {
            app_id: self.app_id.trim().to_owned(),
            kind: self.kind,
            details_url: details
                .as_ref()
                .and_then(|_| link(&self.details_url, limits::FIELD_URL)),
            state_url: state
                .as_ref()
                .and_then(|_| link(&self.state_url, limits::FIELD_URL)),
            name,
            details,
            state,
            display: self.display,
            large,
            small,
            buttons: buttons.take(limits::BUTTONS).collect(),
            start_ms,
            end_ms,
            party: self.party.filter(|p| p.size > 0 && p.size <= p.max),
        };
        (rendered, texts.missing)
    }

    /// When this activity reads differently although nothing happened: a variable that follows the
    /// clock, a countdown that ends, or midnight for the time of day.
    pub fn next_change_ms(&self, input: &RenderInput<'_>) -> Option<i64> {
        let now = input.now.unix_ms;
        let (start, end) = self.window(input);
        let step = |from: i64| now + MINUTE_MS - (now - from).rem_euclid(MINUTE_MS);
        let texts = self.variables().into_iter().filter_map(|v| match v {
            Var::Elapsed => start.map(step),
            Var::Remaining => end.filter(|e| *e > now).map(step),
            Var::Time => Some(input.now.minute_start_ms() + MINUTE_MS),
            Var::Date | Var::Weekday => Some(input.now.next_minute_ms(0)),
            _ => None,
        });
        let daily = matches!(self.timer, Timer::Clock | Timer::Until { .. });
        let midnight = daily.then(|| input.now.next_minute_ms(0));
        texts.chain(end.filter(|e| *e > now)).chain(midnight).min()
    }

    /// Everything about this activity that Discord would refuse or show differently.
    pub fn check(&self) -> Vec<Issue> {
        use {IssueCode::*, Severity::*};
        let mut out = Vec::new();
        let mut add = |field: &str, code, severity, detail: String| {
            out.push(Issue {
                field: field.to_owned(),
                code,
                severity,
                detail,
            });
        };

        for (field, text) in self.text_fields() {
            let text = text.trim();
            let (known, unknown) = vars::references(text);
            // With variables the final length is unknown. Rendering clips it.
            let fixed = known.is_empty() && unknown.is_empty();
            for name in unknown {
                add(field, UnknownVariable, Error, name);
            }
            if fixed && units(text) > limits::TEXT_MAX {
                add(field, TooLong, Error, limits::TEXT_MAX.to_string());
            }
            if fixed && units(text) == 1 && field != "name" {
                add(field, TooShort, Warning, limits::TEXT_MIN.to_string());
            }
        }

        let links = [
            ("detailsUrl", &self.details_url, &self.details),
            ("stateUrl", &self.state_url, &self.state),
            ("large.url", &self.large.url, &self.large.src),
            ("small.url", &self.small.url, &self.small.src),
        ];
        for (field, url, anchor) in links {
            let url = url.trim();
            if url.is_empty() {
                continue;
            }
            if !is_web(url) {
                add(field, BadUrl, Error, String::new());
            } else if units(&encode_url(url)) > limits::FIELD_URL {
                add(field, TooLong, Error, limits::FIELD_URL.to_string());
            } else if anchor.trim().is_empty() {
                add(field, LinkWithoutText, Warning, String::new());
            }
        }

        for (field, src) in [
            ("large.src", &self.large.src),
            ("small.src", &self.small.src),
        ] {
            let src = src.trim();
            if src.contains("://") && !is_https(src) {
                add(field, BadUrl, Error, String::new());
            } else if units(&encode_url(src)) > limits::IMAGE {
                add(field, TooLong, Error, limits::IMAGE.to_string());
            }
        }
        if self.large.src.trim().is_empty() && !self.small.src.trim().is_empty() {
            add("small.src", SmallWithoutLarge, Warning, String::new());
        }

        if self.buttons.len() > limits::BUTTONS {
            add(
                "buttons",
                TooManyButtons,
                Error,
                limits::BUTTONS.to_string(),
            );
        }
        for (i, b) in self.buttons.iter().enumerate() {
            let (label, url) = (b.label.trim(), b.url.trim());
            let (label_field, url_field) =
                (format!("buttons.{i}.label"), format!("buttons.{i}.url"));
            if label.is_empty() {
                add(&label_field, MissingLabel, Error, String::new());
            } else if units(label) > limits::BUTTON_LABEL {
                add(
                    &label_field,
                    TooLong,
                    Error,
                    limits::BUTTON_LABEL.to_string(),
                );
            }
            if url.is_empty() {
                add(&url_field, MissingUrl, Error, String::new());
            } else if !is_web(url) {
                add(&url_field, BadUrl, Error, String::new());
            } else if units(&encode_url(url)) > limits::BUTTON_URL {
                add(&url_field, TooLong, Error, limits::BUTTON_URL.to_string());
            }
        }

        if self.party.is_some_and(|p| p.size == 0 || p.size > p.max) {
            add("party", BadParty, Error, String::new());
        }
        let bad_timer = match self.timer {
            Timer::Countdown { minutes } => minutes == 0 || minutes > 7 * 24 * 60,
            Timer::Until { minute } => minute >= crate::time::DAY_MINUTES,
            Timer::Custom {
                start: None,
                end: None,
            } => true,
            Timer::Custom {
                start: Some(s),
                end: Some(e),
            } => e <= s,
            _ => false,
        };
        if bad_timer {
            add("timer", BadTimer, Error, String::new());
        }
        if !self.app_id.trim().is_empty() && !is_app_id(&self.app_id) {
            add("appId", BadAppId, Error, String::new());
        }
        out
    }
}

/// Discord identifiers are 64-bit snowflakes: 17 to 20 digits.
pub fn is_app_id(id: &str) -> bool {
    let id = id.trim();
    (17..=20).contains(&id.len())
        && id.bytes().all(|b| b.is_ascii_digit())
        && id.parse::<u64>().is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::time::at;

    fn render(a: &Activity, values: &Values) -> Rendered {
        let now = at(0, 10, 0);
        let since_ms = now.unix_ms - 90 * MINUTE_MS;
        a.render(&RenderInput {
            now,
            since_ms,
            playback: Playback::default(),
            values,
            fallbacks: &Values::new(),
        })
        .0
    }

    #[test]
    fn empty_activity_is_valid_and_renders_nothing() {
        assert!(Activity::default().check().is_empty());
        assert_eq!(
            render(&Activity::default(), &Values::new()),
            Rendered::default()
        );
    }

    #[test]
    fn elapsed_is_available_as_text() {
        let a = Activity {
            state: "Focused for {elapsed}".into(),
            timer: Timer::Elapsed,
            ..Default::default()
        };
        assert_eq!(
            render(&a, &Values::new()).state.unwrap(),
            "Focused for 1h 30m"
        );
        // Without a timer there is nothing to measure, so the text is dropped.
        let a = Activity {
            timer: Timer::None,
            ..a
        };
        assert_eq!(render(&a, &Values::new()).state, None);
    }

    #[test]
    fn countdown_and_until_have_ends() {
        let a = Activity {
            timer: Timer::Countdown { minutes: 100 },
            state: "{remaining} left".into(),
            ..Default::default()
        };
        assert_eq!(render(&a, &Values::new()).state.unwrap(), "10m left");
        let until = |minute, since: i64| {
            let a = Activity {
                timer: Timer::Until { minute },
                state: "{remaining|over}".into(),
                ..Default::default()
            };
            let (values, now) = (Values::new(), at(0, 10, 0));
            let input = RenderInput {
                now,
                since_ms: now.unix_ms - since * MINUTE_MS,
                playback: Playback::default(),
                values: &values,
                fallbacks: &values,
            };
            let r = a.render(&input).0;
            (r.end_ms.map(|e| (e - now.unix_ms) / MINUTE_MS), r.state)
        };
        assert_eq!(until(11 * 60, 90), (Some(60), Some("1h 00m".into())));
        assert_eq!(until(9 * 60, 30), (Some(23 * 60), Some("23h 00m".into())));
        assert_eq!(until(9 * 60, 90), (None, Some("over".into())), "over today");
    }

    #[test]
    fn a_timer_that_ran_out_leaves_no_running_clock() {
        let now = at(0, 10, 0).unix_ms;
        for timer in [
            Timer::Countdown { minutes: 5 },
            Timer::Custom {
                start: Some(now - 9_000),
                end: Some(now - 1_000),
            },
            Timer::Custom {
                start: Some(0),
                end: Some(i64::MAX),
            },
        ] {
            let a = Activity {
                timer,
                details: "{remaining|over}".into(),
                ..Default::default()
            };
            let r = render(&a, &Values::new());
            assert_eq!((r.start_ms, r.end_ms), (None, None), "{timer:?}");
            assert_eq!(r.details.as_deref(), Some("over"));
        }
    }

    #[test]
    fn only_plain_addresses_are_links() {
        for good in [
            "https://example.com",
            "http://a.b-c.de:8080/x?y=%20#z",
            "https://[::1]:80/",
            "https://example.com./é",
            "HTTPS://EXAMPLE.COM/a_b",
        ] {
            assert!(is_web(good), "{good}");
        }
        for bad in [
            "https://",
            "https://a b",
            "https://example.com/{x}",
            "https://example.com/a|b",
            "https://example.com/<b>",
            "https://example.com/%zz",
            "https://example.com/%4",
            "https://example.com:99999",
            "https://example.com:x",
            "https://[::1",
            "https://user@example.com",
            "https://a..b",
            "ftp://example.com",
        ] {
            assert!(!is_web(bad), "{bad}");
        }
    }

    #[test]
    fn long_values_are_clipped_on_a_character_boundary() {
        let values = Values::from([(Var::Track, "é".repeat(300))]);
        let a = Activity {
            details: "{track}".into(),
            ..Default::default()
        };
        let text = render(&a, &values).details.unwrap();
        assert_eq!(units(&text), limits::TEXT_MAX);
        assert!(text.ends_with('…'));
    }

    #[test]
    fn only_activities_that_follow_the_clock_ask_for_a_refresh() {
        let now = at(0, 10, 0).plus_ms(20_000);
        let next = |a: Activity| {
            let values = Values::new();
            let input = RenderInput {
                now,
                since_ms: now.unix_ms - 90_000,
                playback: Playback::default(),
                values: &values,
                fallbacks: &values,
            };
            a.next_change_ms(&input).map(|t| t - now.unix_ms)
        };
        let base = Activity {
            timer: Timer::Elapsed,
            details: "Working".into(),
            ..Default::default()
        };
        assert_eq!(next(base.clone()), None, "Discord counts by itself");
        assert_eq!(
            next(Activity {
                state: "{elapsed}".into(),
                ..base.clone()
            }),
            Some(30_000)
        );
        assert_eq!(
            next(Activity {
                state: "{time}".into(),
                ..base.clone()
            }),
            Some(40_000)
        );
        assert_eq!(
            next(Activity {
                timer: Timer::Countdown { minutes: 2 },
                ..base.clone()
            }),
            Some(30_000)
        );
        assert_eq!(
            next(Activity {
                timer: Timer::Countdown { minutes: 1 },
                ..base
            }),
            None,
            "already over"
        );
    }

    #[test]
    fn emoji_count_as_discord_counts_them() {
        assert_eq!(units("🎧"), 2);
        let a = Activity {
            details: "🎧".repeat(65),
            ..Default::default()
        };
        assert_eq!(a.check()[0].code, IssueCode::TooLong);
        let r = render(
            &Activity {
                details: format!("{}{{track|}}", "🎧".repeat(65)),
                ..a
            },
            &Values::new(),
        );
        assert!(units(&r.details.unwrap()) <= limits::TEXT_MAX);
    }

    #[test]
    fn unusable_parts_are_dropped_instead_of_failing_the_update() {
        let a = Activity {
            large: Image {
                src: "http://insecure.example/a.png".into(),
                ..Default::default()
            },
            buttons: vec![
                Button {
                    label: "ok".into(),
                    url: "https://example.com".into(),
                },
                Button {
                    label: "script".into(),
                    url: "javascript:alert(1)".into(),
                },
            ],
            party: Some(Party { size: 5, max: 2 }),
            details_url: "https://example.com".into(),
            ..Default::default()
        };
        let r = render(&a, &Values::new());
        assert_eq!(
            (r.large, r.party, r.details_url, r.buttons.len()),
            (None, None, None, 1)
        );
    }

    #[test]
    fn check_reports_each_problem_once() {
        use IssueCode::*;
        let a = Activity {
            app_id: "123".into(),
            name: "x".into(), // one character is fine here
            details: "a".repeat(129),
            state: "{nope}".into(),
            state_url: "ftp://x".into(),
            large: Image {
                text: "x".into(),
                ..Default::default()
            },
            small: Image {
                src: "key".into(),
                ..Default::default()
            },
            buttons: vec![Button {
                label: "b".repeat(33),
                url: String::new(),
            }],
            timer: Timer::Custom {
                start: Some(5),
                end: Some(1),
            },
            ..Default::default()
        };
        let got: Vec<_> = a.check().into_iter().map(|i| (i.field, i.code)).collect();
        let want = [
            ("details", TooLong),
            ("state", UnknownVariable),
            ("large.text", TooShort),
            ("stateUrl", BadUrl),
            ("small.src", SmallWithoutLarge),
            ("buttons.0.label", TooLong),
            ("buttons.0.url", MissingUrl),
            ("timer", BadTimer),
            ("appId", BadAppId),
        ];
        assert_eq!(got, want.map(|(f, c)| (f.to_owned(), c)));
    }

    #[test]
    fn urls_need_a_host() {
        let cases = [
            ("https://a.b/c?d", true),
            ("HTTPS://a.b", true),
            ("https://", false),
            ("https:///x", false),
            ("https://a b", false),
            ("é", false),
            ("https://é.fr", false),
        ];
        for (url, ok) in cases {
            assert_eq!(is_https(url), ok, "{url}");
        }
    }

    #[test]
    fn addresses_are_sent_as_ascii() {
        assert_eq!(
            link("https://a.b/é?q=ع", 256).unwrap(),
            "https://a.b/%C3%A9?q=%D8%B9"
        );
    }

    #[test]
    fn older_files_without_new_fields_still_load() {
        let a: Activity =
            serde_json::from_str(r#"{"details":"hi","timer":{"type":"countdown","minutes":5}}"#)
                .unwrap();
        assert_eq!(
            (a.details.as_str(), a.timer),
            ("hi", Timer::Countdown { minutes: 5 })
        );
    }
}
