use crate::vars::{Source, Values, Var};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub enum Theme {
    #[default]
    System,
    Light,
    Dark,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub enum Channel {
    #[default]
    Stable,
    Beta,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase", default)]
pub struct Appearance {
    pub theme: Theme,
    /// Name of a built-in accent. The interface owns the list.
    pub accent: String,
    /// BCP 47 language tag. Empty follows the system.
    pub language: String,
    /// Size of the interface in percent, 80 to 200.
    pub text_size: u16,
}

impl Default for Appearance {
    fn default() -> Self {
        Self {
            theme: Theme::System,
            accent: "default".into(),
            language: String::new(),
            text_size: 100,
        }
    }
}

/// How an application is chosen when several known ones are open.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub enum DetectionMode {
    /// The application in front.
    #[default]
    Foreground,
    /// The highest application in the user's list that is running.
    Order,
}

/// Application detection. Off until the user turns it on.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase", default)]
pub struct Detection {
    pub enabled: bool,
    pub mode: DetectionMode,
    /// A new application has to stay in front this long before the profile changes.
    pub delay_s: u32,
    /// Keep an application's profile this long after leaving it for an unknown one.
    pub linger_s: u32,
    /// A profile picked by hand wins over applications.
    pub manual_first: bool,
}

impl Default for Detection {
    fn default() -> Self {
        Self {
            enabled: false,
            mode: DetectionMode::Foreground,
            delay_s: 3,
            linger_s: 120,
            manual_first: false,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase", default)]
pub struct Idle {
    /// Hide the presence after `minutes` without input.
    pub enabled: bool,
    pub minutes: u32,
    /// Hide the presence while the session is locked.
    pub on_lock: bool,
}

impl Default for Idle {
    fn default() -> Self {
        Self {
            enabled: false,
            minutes: 10,
            on_lock: false,
        }
    }
}

/// How long a profile picked by hand overrides automations.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ManualHold {
    /// Until the automations would pick something else.
    #[default]
    UntilChange,
    Minutes {
        minutes: u32,
    },
    /// Until the user resumes automations.
    UntilResumed,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase", default)]
pub struct Startup {
    /// The user's choice. The operating system entry is the source of truth and is re-read.
    pub at_login: bool,
    pub restore_last: bool,
    /// Keep the engine running after the window closes.
    pub background: bool,
}

impl Default for Startup {
    fn default() -> Self {
        Self {
            at_login: false,
            restore_last: true,
            background: true,
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase", default)]
pub struct Integrations {
    pub editor: bool,
    pub browser: bool,
    pub media: bool,
    /// Browsers count as media players too. Their tabs say more than a music player does, and the
    /// extension asks per site, so this is a choice of its own.
    pub media_from_browsers: bool,
    /// Per-site switches by registrable name, such as `github.com`. A missing site is off.
    pub sites: BTreeMap<String, bool>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase", default)]
pub struct Updates {
    pub automatic: bool,
    pub channel: Channel,
    /// "Remind me later": the interface does not mention an update before this time.
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub remind_ms: i64,
}

impl Default for Updates {
    fn default() -> Self {
        Self {
            automatic: true,
            channel: Channel::Stable,
            remind_ms: 0,
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub onboarded: bool,
    /// Discord application used by profiles without their own. Empty uses the built-in one.
    pub app_id: String,
    pub appearance: Appearance,
    pub detection: Detection,
    pub idle: Idle,
    pub manual_hold: ManualHold,
    /// Shown when nothing else applies.
    pub fallback_profile: Option<String>,
    pub startup: Startup,
    pub integrations: Integrations,
    /// Sensitive variables the user has explicitly allowed.
    pub allowed: BTreeSet<Var>,
    /// Text used when a variable has no value.
    #[cfg_attr(feature = "ts", ts(type = "Partial<Record<Var, string>>"))]
    pub fallbacks: Values,
    pub updates: Updates,
}

impl Settings {
    fn source_enabled(&self, source: Source) -> bool {
        match source {
            Source::Builtin => true,
            Source::Detection => self.detection.enabled,
            Source::Editor => self.integrations.editor,
            Source::Browser => self.integrations.browser,
            // An allowed page can report what it plays as well.
            Source::Media => self.integrations.media || self.integrations.browser,
        }
    }

    /// Whether a value for this variable may be shown at all.
    pub fn permits(&self, var: Var) -> bool {
        self.source_enabled(var.source()) && (!var.sensitive() || self.allowed.contains(&var))
    }

    /// Replace out-of-range values from a hand-edited or damaged file.
    pub fn sanitise(&mut self) {
        self.detection.delay_s = self.detection.delay_s.min(600);
        self.detection.linger_s = self.detection.linger_s.min(24 * 3600);
        self.idle.minutes = self.idle.minutes.clamp(1, 24 * 60);
        if !self.app_id.is_empty() && !crate::activity::is_app_id(&self.app_id) {
            self.app_id.clear();
        }
        self.allowed.retain(|v| v.sensitive());
        self.appearance.text_size = self.appearance.text_size.clamp(80, 200);
    }

    /// Switch off everything that looks at what the user does. For settings that may be older than
    /// what the user last chose: they must never reveal more than the lost ones did.
    pub fn withdraw_consent(&mut self) {
        self.detection.enabled = false;
        self.integrations.editor = false;
        self.integrations.browser = false;
        self.integrations.media = false;
        self.integrations.media_from_browsers = false;
        self.allowed.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn everything_personal_is_off_by_default() {
        let s = Settings::default();
        assert!(!s.detection.enabled && !s.startup.at_login);
        for v in Var::ALL {
            assert_eq!(s.permits(*v), v.source() == Source::Builtin, "{v:?}");
        }
    }

    #[test]
    fn sensitive_variables_need_the_source_and_the_permission() {
        let mut s = Settings::default();
        s.integrations.editor = true;
        assert!(s.permits(Var::Language) && !s.permits(Var::Filename));
        s.allowed.insert(Var::Filename);
        assert!(s.permits(Var::Filename));
        s.integrations.editor = false;
        assert!(!s.permits(Var::Filename));
    }

    #[test]
    fn damaged_values_are_repaired() {
        let mut s: Settings = serde_json::from_str(
            r#"{"appId":"nope","idle":{"minutes":0},"detection":{"delayS":99999}}"#,
        )
        .unwrap();
        s.sanitise();
        assert_eq!(
            (s.app_id.as_str(), s.idle.minutes, s.detection.delay_s),
            ("", 1, 600)
        );
    }
}
