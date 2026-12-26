//! What the engine and the interface say to each other. `docs/PROTOCOL.md` describes the wire.

use crate::{
    Activity, AppRef, Library, Profile, Reason, Rendered, Rule, Settings, Values, Var,
    activity::Issue, settings::ManualHold,
};
use serde::{Deserialize, Serialize};

/// The signed-in Discord user, for the preview. Never logged and never stored.
#[derive(Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(default)]
pub struct DiscordUser {
    pub id: String,
    pub username: String,
    pub global_name: Option<String>,
    pub avatar: Option<String>,
}

impl std::fmt::Debug for DiscordUser {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("DiscordUser(..)")
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Connection {
    /// No Discord application ID is set.
    #[default]
    NoAppId,
    /// Discord is not running.
    Searching,
    Connecting,
    Connected {
        user: DiscordUser,
    },
    /// Discord is running and nobody is signed in.
    SignedOut,
    /// Discord does not know the application ID, or it is offline and cannot check.
    AppIdRefused,
    /// Discord speaks a newer protocol.
    Outdated,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct SeenApp {
    /// Platform key, such as `figma.exe`.
    pub key: String,
    /// Path of the program, for its icon.
    pub path: String,
    /// Known application behind the key.
    pub id: Option<String>,
    pub name: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct SourceInfo {
    pub kind: crate::vars::Source,
    pub name: String,
    /// The integration is switched on in settings.
    pub allowed: bool,
    pub active: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub enum Notice {
    /// The library was damaged and its previous version was restored.
    LibraryRestored,
    /// The library was damaged and could not be restored. The damaged file was kept.
    LibraryReset,
    /// Some entries of the library could not be read and were left out. A copy was kept.
    LibraryRepaired,
    /// The library was written by a newer version. A copy was kept before anything was changed.
    LibraryNewer,
    /// The previous settings were restored. Detection and integrations are off until switched on
    /// again, because the lost settings may have been stricter.
    SettingsRestored,
    SettingsReset,
    /// A file cannot be read right now, for example because another program locks it. Nothing is
    /// written over it.
    Unreadable,
    /// The last state could not be read, so the engine started in private mode.
    StartedPrivate,
    /// Something above happened at the start, so the presence starts paused.
    StartedPaused,
    /// Changes cannot be written to disk.
    CannotSave,
}

/// What the operating system lets this app do in the current session. The interface uses it to
/// say plainly what does not work, instead of offering a switch that does nothing.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase", default)]
pub struct Capabilities {
    /// Seeing which application is in front.
    pub foreground: bool,
    /// Seeing applications open and close.
    pub launches: bool,
    /// Knowing how long there was no input.
    pub idle: bool,
    /// Knowing that the session is locked.
    pub lock: bool,
    /// Reading what the system's media controls show.
    pub media: bool,
    /// Shortcuts that work while another application is in front.
    pub shortcuts: bool,
    /// A panel or menu bar that shows the tray icon.
    pub tray: bool,
}

/// A newer version that can be installed.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase", default)]
pub struct Update {
    pub version: String,
    /// What is new, as Markdown.
    pub notes: String,
    /// Such as `2026-12-25`.
    pub date: Option<String>,
}

/// The engine has just been started again by the updater.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase", default)]
pub struct FinishedUpdate {
    pub version: String,
    /// `false`: it did not work, and the version from before is back.
    pub ok: bool,
}

/// Everything about right now.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase", default)]
pub struct State {
    pub version: String,
    pub connection: Connection,
    /// This build contains a Discord application ID, so users need not bring their own.
    pub built_in_app: bool,
    pub profile: Option<String>,
    pub reason: Reason,
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub since_ms: i64,
    /// Another profile is waiting for its delay.
    pub pending: bool,
    /// What Discord was asked to show.
    pub rendered: Option<Rendered>,
    /// Discord confirmed `rendered`.
    pub confirmed: bool,
    pub missing: Vec<Var>,
    /// Images Discord did not recognise: `large_image`, `small_image`.
    pub dropped_images: Vec<String>,
    /// Discord's message when it refused the activity.
    pub refused: Option<String>,
    /// The user's own pick is overriding automations.
    pub holding: bool,
    #[cfg_attr(feature = "ts", ts(type = "number | null"))]
    pub hold_until_ms: Option<i64>,
    pub paused: bool,
    #[cfg_attr(feature = "ts", ts(type = "number | null"))]
    pub paused_until_ms: Option<i64>,
    pub private: bool,
    #[cfg_attr(feature = "ts", ts(type = "number | null"))]
    pub private_until_ms: Option<i64>,
    pub foreground: Option<SeenApp>,
    pub sources: Vec<SourceInfo>,
    /// Current values the user allows.
    #[cfg_attr(feature = "ts", ts(type = "Partial<Record<Var, string>>"))]
    pub values: Values,
    /// Profiles whose shortcut belongs to another application.
    pub failed_shortcuts: Vec<String>,
    /// The operating system starts the engine at sign-in.
    pub starts_at_login: bool,
    pub capabilities: Capabilities,
    /// A newer version was found.
    pub update: Option<Update>,
    /// Until the user dismisses it.
    pub finished_update: Option<FinishedUpdate>,
    pub notices: Vec<Notice>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(
    tag = "method",
    content = "params",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Request {
    /// Answered with [`Everything`].
    Load,
    /// An empty identifier creates a profile. Answered with the stored [`Profile`].
    SaveProfile {
        profile: Profile,
    },
    DeleteProfile {
        id: String,
    },
    /// Bring back a profile deleted since the engine started, in its old place and with its draft,
    /// its links and its place in rules. Answered with [`Everything`].
    UndeleteProfile {
        id: String,
    },
    OrderProfiles {
        ids: Vec<String>,
    },
    /// Keep unsaved edits. `None` discards them.
    SetDraft {
        id: String,
        activity: Option<Activity>,
    },
    /// Show a profile. `hold` overrides how long it wins over automations.
    Activate {
        id: String,
        hold: Option<ManualHold>,
    },
    Clear,
    Pause {
        minutes: Option<u32>,
    },
    Resume,
    /// End a manual pick.
    ResumeAutomations,
    SetPrivate {
        on: bool,
        minutes: Option<u32>,
    },
    /// Fill in an activity with the current values. Answered with [`Preview`].
    Render {
        activity: Activity,
        profile: String,
        subject: String,
    },
    SetRules {
        rules: Vec<Rule>,
    },
    /// Answered with [`RuleTest`].
    TestRule {
        rule: Rule,
    },
    SetApps {
        apps: Vec<AppRef>,
    },
    /// Applications seen in front since the engine started. Answered with a list of [`SeenApp`].
    RecentApps,
    SetSettings {
        settings: Settings,
    },
    SetStartup {
        on: bool,
    },
    SetFavoriteTemplates {
        ids: Vec<String>,
    },
    /// Add profiles, rules and applications. With `replace`, the current library goes first.
    Import {
        library: Library,
        replace: bool,
    },
    /// Delete all data and return to defaults.
    Erase,
    RetryDiscord,
    DismissNotices,
    /// Result of an update check. Checks that fail are not reported.
    UpdateFound {
        update: Option<Update>,
    },
    /// Bring up the interface.
    Open {
        page: Option<String>,
    },
    /// First request of an interface: is another one open? If so, that one comes to the front.
    /// Answered with [`Focused`].
    Focus {
        page: Option<String>,
    },
    Quit,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct Focused {
    /// Another interface was open and is coming to the front.
    pub other: bool,
    /// Version of the engine, which an update may have left behind.
    pub version: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct Everything {
    pub state: State,
    pub library: Library,
    pub settings: Settings,
    pub known_apps: Vec<KnownAppInfo>,
    pub variables: Vec<VarInfo>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct KnownAppInfo {
    pub id: String,
    pub name: String,
    pub starter: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct VarInfo {
    pub name: Var,
    pub source: crate::vars::Source,
    pub sensitive: bool,
    pub example: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct Preview {
    pub rendered: Rendered,
    pub missing: Vec<Var>,
    pub issues: Vec<Issue>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct RuleTest {
    /// Answer for each condition, in order.
    pub conditions: Vec<bool>,
    pub matches: bool,
    /// Code of the reason why the rule cannot work.
    pub problem: Option<String>,
}
