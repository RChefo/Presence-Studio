//! Model and decision logic for Presence Studio.
//!
//! Nothing here touches the operating system, the clock or the network. Callers pass in the
//! current time and context, which keeps every rule reproducible in tests.

#![forbid(unsafe_code)]

pub mod activity;
pub mod api;
pub mod apps;
pub mod arbiter;
pub mod library;
pub mod pace;
pub mod rules;
pub mod settings;
pub mod time;
pub mod vars;

pub use activity::{
    Activity, ActivityKind, Button, Image, Issue, Party, Rendered, StatusDisplay, Timer,
};
pub use apps::{AppPrivacy, AppRef, KnownApp};
pub use arbiter::{Arbiter, Context, Decision, Outcome, Reason};
pub use library::{Library, Profile};
pub use rules::{Action, Condition, Join, Order, Rule, Trigger};
pub use settings::Settings;
pub use time::Now;
pub use vars::{Values, Var};
