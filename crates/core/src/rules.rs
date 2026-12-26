//! Automation rules.
//!
//! A rule without a trigger *holds*: it applies while its conditions are true and lets go when
//! they stop, which restores whatever was there before. A rule with a trigger *happens*: it acts
//! once, at that moment, and the result stays until something else changes it.

use crate::time::{DAY_MINUTES, Now, day_included};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Condition {
    /// The application is in front.
    AppActive {
        app: String,
    },
    /// The application is open, in front or not.
    AppRunning {
        app: String,
    },
    /// Local time is in `[from, to)`. A window may cross midnight; `days` names the start day.
    TimeBetween {
        from: u16,
        to: u16,
        days: u8,
    },
    /// No keyboard or mouse input for this long.
    IdleFor {
        minutes: u32,
    },
    Locked,
    MediaPlaying,
    /// An authorised browser reports this site in front, such as `github.com`.
    SiteActive {
        site: String,
    },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Trigger {
    AppOpened {
        app: String,
    },
    AppClosed {
        app: String,
    },
    /// Local minute of the day, on the given days.
    AtTime {
        minute: u16,
        days: u8,
    },
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub enum Order {
    #[default]
    Sequential,
    Random,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Action {
    Activate {
        profile: String,
    },
    Rotate {
        profiles: Vec<String>,
        minutes: u32,
        order: Order,
    },
    /// Show nothing.
    Pause,
    /// Go back to the profile picked before the current one. Only useful with a trigger.
    RestorePrevious,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub enum Join {
    #[default]
    All,
    Any,
}

/// Rules are kept in priority order. The first one that applies wins.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct Rule {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default = "yes")]
    pub enabled: bool,
    #[serde(default)]
    pub trigger: Option<Trigger>,
    #[serde(default)]
    pub join: Join,
    #[serde(default)]
    pub conditions: Vec<Condition>,
    pub action: Action,
    /// The rule has to match for this long before it applies.
    #[serde(default)]
    pub delay_s: u32,
    /// Quiet time after the rule ends, or after it last ran.
    #[serde(default)]
    pub cooldown_s: u32,
}

fn yes() -> bool {
    true
}

/// Facts that conditions are tested against.
#[derive(Clone, Copy, Debug)]
pub struct Facts<'a> {
    pub now: Now,
    /// Identifier of the application in front, if it is a known one.
    pub active: Option<&'a str>,
    pub running: &'a [String],
    pub last_input_ms: i64,
    pub locked: bool,
    pub media: bool,
    pub site: Option<&'a str>,
}

pub fn in_window(now: &Now, from: u16, to: u16, days: u8) -> bool {
    let (m, yesterday) = (now.minute, (now.weekday + 6) % 7);
    if from == to {
        day_included(days, now.weekday)
    } else if from < to {
        (from..to).contains(&m) && day_included(days, now.weekday)
    } else {
        (m >= from && day_included(days, now.weekday)) || (m < to && day_included(days, yesterday))
    }
}

fn site_matches(wanted: &str, site: &str) -> bool {
    site == wanted
        || site
            .strip_suffix(wanted)
            .is_some_and(|rest| rest.ends_with('.'))
}

impl Condition {
    pub fn holds(&self, f: &Facts<'_>) -> bool {
        match self {
            Self::AppActive { app } => f.active == Some(app.as_str()),
            Self::AppRunning { app } => {
                f.active == Some(app.as_str()) || f.running.iter().any(|a| a == app)
            }
            Self::TimeBetween { from, to, days } => in_window(&f.now, *from, *to, *days),
            Self::IdleFor { minutes } => {
                f.now.unix_ms - f.last_input_ms >= i64::from(*minutes) * 60_000
            }
            Self::Locked => f.locked,
            Self::MediaPlaying => f.media,
            Self::SiteActive { site } => f.site.is_some_and(|s| site_matches(site, s)),
        }
    }

    /// When the clock alone could change the answer. Everything else arrives as an event.
    fn next_change_ms(&self, f: &Facts<'_>) -> Option<i64> {
        match self {
            Self::TimeBetween { from, to, .. } => {
                // Midnight matters because the day of the week may be part of the condition.
                Some(
                    f.now
                        .next_minute_ms(*from)
                        .min(f.now.next_minute_ms(*to))
                        .min(f.now.next_minute_ms(0)),
                )
            }
            Self::IdleFor { minutes } => {
                let at = f.last_input_ms + i64::from(*minutes) * 60_000;
                // Once idle, the return of the user has to be looked for.
                Some(if at > f.now.unix_ms {
                    at
                } else {
                    f.now.unix_ms + IDLE_RECHECK_MS
                })
            }
            _ => None,
        }
    }

    pub fn app(&self) -> Option<&str> {
        match self {
            Self::AppActive { app } | Self::AppRunning { app } => Some(app),
            _ => None,
        }
    }
}

/// How often to look for input while the user is idle and a rule or setting cares.
pub const IDLE_RECHECK_MS: i64 = 4_000;

impl Trigger {
    pub fn app(&self) -> Option<&str> {
        match self {
            Self::AppOpened { app } | Self::AppClosed { app } => Some(app),
            Self::AtTime { .. } => None,
        }
    }
}

impl Rule {
    pub fn matches(&self, f: &Facts<'_>) -> bool {
        match self.join {
            Join::All => self.conditions.iter().all(|c| c.holds(f)),
            Join::Any => self.conditions.is_empty() || self.conditions.iter().any(|c| c.holds(f)),
        }
    }

    /// The answer for each condition, for the "test this rule" view.
    pub fn explain(&self, f: &Facts<'_>) -> Vec<bool> {
        self.conditions.iter().map(|c| c.holds(f)).collect()
    }

    pub fn next_change_ms(&self, f: &Facts<'_>) -> Option<i64> {
        use Condition::{IdleFor, TimeBetween};
        // While something fails that only an event can change, the clock does not matter.
        let by_clock = |c: &Condition| matches!(c, TimeBetween { .. } | IdleFor { .. });
        let fails = |c: &Condition| !by_clock(c) && !c.holds(f);
        if self.join == Join::All && self.conditions.iter().any(fails) {
            return None;
        }
        self.conditions
            .iter()
            .filter_map(|c| c.next_change_ms(f))
            .min()
    }

    /// Applications whose opening and closing this rule needs to know about.
    pub fn watched_apps(&self) -> impl Iterator<Item = &str> {
        self.conditions
            .iter()
            .filter_map(Condition::app)
            .chain(self.trigger.iter().filter_map(Trigger::app))
    }

    /// Why this rule cannot work, as a stable code for the interface.
    pub fn problem(&self) -> Option<&'static str> {
        let minute_ok = |m: u16| m < DAY_MINUTES;
        let bad_condition = self.conditions.iter().any(|c| match c {
            Condition::AppActive { app } | Condition::AppRunning { app } => app.is_empty(),
            Condition::TimeBetween { from, to, .. } => !minute_ok(*from) || !minute_ok(*to),
            Condition::IdleFor { minutes } => *minutes == 0,
            Condition::SiteActive { site } => site.is_empty(),
            Condition::Locked | Condition::MediaPlaying => false,
        });
        let bad_trigger = match &self.trigger {
            Some(Trigger::AppOpened { app } | Trigger::AppClosed { app }) => app.is_empty(),
            Some(Trigger::AtTime { minute, .. }) => !minute_ok(*minute),
            None => false,
        };
        match &self.action {
            _ if bad_condition || bad_trigger => Some("incomplete"),
            Action::Activate { profile } if profile.is_empty() => Some("noProfile"),
            Action::Rotate {
                profiles, minutes, ..
            } if profiles.len() < 2 || *minutes == 0 => Some("rotationTooShort"),
            Action::Rotate { .. } if self.trigger.is_some() => Some("rotationNeedsConditions"),
            Action::RestorePrevious if self.trigger.is_none() => Some("restoreNeedsTrigger"),
            Action::Pause if self.trigger.is_none() && self.conditions.is_empty() => {
                Some("alwaysPaused")
            }
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::time::at;

    #[test]
    fn windows_may_cross_midnight() {
        let friday = 1 << 4;
        assert!(in_window(&at(4, 23, 0), 22 * 60, 2 * 60, friday));
        assert!(
            in_window(&at(5, 1, 59), 22 * 60, 2 * 60, friday),
            "Saturday morning belongs to Friday night"
        );
        assert!(!in_window(&at(5, 2, 0), 22 * 60, 2 * 60, friday));
        assert!(
            !in_window(&at(4, 1, 0), 22 * 60, 2 * 60, friday),
            "Friday morning belongs to Thursday night"
        );
        assert!(
            in_window(&at(3, 12, 0), 0, 0, 0),
            "equal bounds mean all day"
        );
    }

    #[test]
    fn sites_match_subdomains_only() {
        assert!(site_matches("github.com", "gist.github.com"));
        assert!(!site_matches("github.com", "notgithub.com"));
    }

    #[test]
    fn stored_rules_are_readable_and_tolerant() {
        let json = r#"{"id":"a","conditions":[{"type":"appActive","app":"figma"}],"action":{"type":"activate","profile":"p"}}"#;
        let r: Rule = serde_json::from_str(json).unwrap();
        assert!(r.enabled && r.problem().is_none() && r.delay_s == 0);
    }

    #[test]
    fn impossible_rules_are_named() {
        let mut r: Rule =
            serde_json::from_str(r#"{"id":"a","action":{"type":"restorePrevious"}}"#).unwrap();
        assert_eq!(r.problem(), Some("restoreNeedsTrigger"));
        r.action = Action::Pause;
        assert_eq!(r.problem(), Some("alwaysPaused"));
        r.action = Action::Rotate {
            profiles: vec!["a".into()],
            minutes: 5,
            order: Order::Random,
        };
        assert_eq!(r.problem(), Some("rotationTooShort"));
    }
}
