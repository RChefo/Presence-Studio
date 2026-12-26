//! Decides what is shown.
//!
//! From strongest to weakest: privacy mode, pause, idle or locked, a profile picked by hand
//! while automations are running, rules in list order, linked applications, the profile picked
//! by hand, the fallback profile.
//!
//! [`Arbiter::step`] is called after every event and at the deadline it returned last time.
//! There is no other timer in the engine, so nothing wakes up while nothing can change.

use crate::{
    Action, AppRef, Library, Now, Order, Rule, Settings, Trigger,
    rules::{Facts, IDLE_RECHECK_MS},
    settings::{DetectionMode, ManualHold},
    time::day_included,
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Returning to a profile within this time continues its timer instead of restarting it.
const RESUME_WITHIN_MS: i64 = 5 * 60_000;
const REMEMBERED: usize = 8;
/// Local time jumps back by this much at most, when the time zone changes.
const CLOCK_BACK_MINUTES: i64 = 26 * 60;
/// Small corrections of the clock must not repeat what has just happened.
const CLOCK_FIXED_MS: i64 = 10 * 60_000;

/// What the platform and the integrations currently report.
#[derive(Clone, Debug, Default)]
pub struct Context {
    /// Known application in front. `None` for unknown and ignored ones.
    pub active: Option<String>,
    /// Known applications that are open. Only those that something asked for.
    pub running: Vec<String>,
    pub last_input_ms: i64,
    pub locked: bool,
    pub media: bool,
    pub site: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Reason {
    /// Nothing has been picked yet.
    #[default]
    Nothing,
    Privacy,
    Paused,
    Idle,
    Locked,
    /// Picked by the user.
    Manual,
    /// Cleared by the user.
    Cleared,
    Rule {
        id: String,
    },
    App {
        id: String,
    },
    Fallback,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Outcome {
    pub profile: Option<String>,
    pub reason: Reason,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Decision {
    pub outcome: Outcome,
    /// When the shown profile became active.
    pub since_ms: i64,
    /// A different outcome is waiting for its delay.
    pub pending: bool,
    /// Call `step` again no later than this.
    pub wake_ms: Option<i64>,
}

/// The user's own choice while automations are running.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Hold {
    /// `None` keeps the presence cleared.
    pub profile: Option<String>,
    kind: ManualHold,
    until_ms: Option<i64>,
    /// End when automations pick something other than this.
    against: Option<Outcome>,
}

#[derive(Clone, Debug, Default)]
struct RuleState {
    matching_since: Option<i64>,
    active: bool,
    quiet_until: i64,
    /// Rotation position: slot number, index into the profiles.
    slot: Option<(i64, usize)>,
    started_ms: i64,
    /// A triggered rule waiting for its delay.
    fires_at: Option<i64>,
}

/// The part of the state that survives a restart.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Session {
    pub base: Option<String>,
    pub previous: Option<String>,
    pub paused: bool,
    pub paused_until_ms: Option<i64>,
    /// Privacy mode is restored too: a restart must never reveal anything.
    pub private: bool,
    pub private_until_ms: Option<i64>,
    /// The choice made by hand is restored too: what was cleared must not come back by itself.
    pub hold: Option<Hold>,
    /// Local minute up to which time triggers were handled, so that a restart neither repeats
    /// one nor misses one of today.
    pub checked: i64,
    /// When that was written. Later than now means that the clock was wrong.
    pub checked_ms: i64,
    /// What was shown when the engine ended: profile, since when, and when it ended.
    pub last: Option<(String, i64, i64)>,
}

#[derive(Debug, Default)]
pub struct Arbiter {
    session: Session,
    /// Like [`Session::checked`], but follows the clock without being written every time.
    checked: i64,
    checked_ms: i64,
    rules: BTreeMap<String, RuleState>,
    /// Last known application in front, and when it stopped being in front.
    last_app: Option<(String, Option<i64>)>,
    shown: Outcome,
    since_ms: i64,
    waiting: Option<(Outcome, i64)>,
    remembered: Vec<(String, i64, i64)>,
    /// The user acted, so the next change skips every delay.
    direct: bool,
    /// The first profile after an update goes on with the time it had.
    going_on: bool,
}

fn earliest(slot: &mut Option<i64>, at: i64) {
    *slot = Some(slot.map_or(at, |s| s.min(at)));
}

impl Arbiter {
    pub fn new(session: Session) -> Self {
        Self {
            checked: session.checked,
            checked_ms: session.checked_ms,
            session,
            direct: true,
            ..Default::default()
        }
    }

    pub fn session(&self) -> &Session {
        &self.session
    }

    /// Remember what is shown, for an engine that starts in a moment.
    pub fn leave(&mut self, now: &Now) {
        let shown = self.shown.profile.clone();
        self.session.last = shown.map(|p| (p, self.since_ms, now.unix_ms));
    }

    /// Go on as if the engine had never ended. Only for a restart the user did not ask for.
    pub fn go_on(&mut self) {
        self.remembered.extend(self.session.last.take());
        self.going_on = !self.remembered.is_empty();
    }

    pub fn holding(&self) -> bool {
        self.session.hold.is_some()
    }

    /// When the manual choice ends by itself.
    pub fn hold_until_ms(&self) -> Option<i64> {
        self.session.hold.as_ref().and_then(|h| h.until_ms)
    }

    fn set_base(&mut self, profile: Option<String>) {
        if self.session.base != profile {
            let old = std::mem::replace(&mut self.session.base, profile);
            if old.is_some() {
                self.session.previous = old;
            }
        }
    }

    /// The user picked a profile.
    pub fn activate(&mut self, profile: &str, hold: ManualHold, now: &Now) {
        self.set_base(Some(profile.to_owned()));
        self.session.paused = false;
        self.start_hold(Some(profile.to_owned()), hold, now);
    }

    /// The user cleared the presence. Nothing is shown until something changes.
    pub fn clear(&mut self, settings: &Settings, now: &Now) {
        self.set_base(None);
        self.start_hold(None, settings.manual_hold, now);
    }

    fn start_hold(&mut self, profile: Option<String>, kind: ManualHold, now: &Now) {
        let until_ms = match kind {
            ManualHold::Minutes { minutes } => Some(now.unix_ms + i64::from(minutes) * 60_000),
            _ => None,
        };
        self.session.hold = Some(Hold {
            profile,
            kind,
            until_ms,
            against: None,
        });
        self.direct = true;
    }

    /// End a manual choice and let automations decide again.
    pub fn resume_automations(&mut self) {
        self.session.hold = None;
        self.direct = true;
    }

    pub fn pause(&mut self, until_ms: Option<i64>) {
        self.session.paused = true;
        self.session.paused_until_ms = until_ms;
        self.direct = true;
    }

    pub fn resume(&mut self) {
        self.session.paused = false;
        self.session.paused_until_ms = None;
        self.direct = true;
    }

    pub fn set_private(&mut self, on: bool, until_ms: Option<i64>) {
        self.session.private = on;
        self.session.private_until_ms = until_ms.filter(|_| on);
        self.direct = true;
    }

    /// A profile was deleted.
    pub fn forget(&mut self, profile: &str) {
        let gone = |p: &Option<String>| p.as_deref() == Some(profile);
        if gone(&self.session.base) {
            self.session.base = None;
        }
        if gone(&self.session.previous) {
            self.session.previous = None;
        }
        if self.session.hold.as_ref().is_some_and(|h| gone(&h.profile)) {
            self.session.hold = None;
        }
        self.direct = true;
    }

    /// The user changed the rules. A time that has passed already must not count as missed.
    pub fn rules_changed(&mut self) {
        self.remember_checked();
    }

    fn remember_checked(&mut self) {
        (self.session.checked, self.session.checked_ms) = (self.checked, self.checked_ms);
    }

    /// An application was opened or closed.
    pub fn app_event(&mut self, opened: bool, app: &str, lib: &Library, ctx: &Context, now: &Now) {
        for rule in lib
            .rules
            .iter()
            .filter(|r| r.enabled && r.problem().is_none())
        {
            let hit = match &rule.trigger {
                Some(Trigger::AppOpened { app: a }) => opened && a == app,
                Some(Trigger::AppClosed { app: a }) => !opened && a == app,
                _ => false,
            };
            if hit {
                self.schedule(rule, ctx, now);
            }
        }
    }

    fn schedule(&mut self, rule: &Rule, ctx: &Context, now: &Now) {
        let state = self.rules.entry(rule.id.clone()).or_default();
        if now.unix_ms >= state.quiet_until && rule.matches(&facts(ctx, now)) {
            state.fires_at = Some(now.unix_ms + i64::from(rule.delay_s) * 1000);
        }
    }

    /// Decide again. Cheap enough to call after every event.
    pub fn step(
        &mut self,
        lib: &Library,
        settings: &Settings,
        ctx: &Context,
        now: &Now,
    ) -> Decision {
        let t = now.unix_ms;
        let mut wake = None;

        let expired = |until: Option<i64>| until.is_some_and(|u| t >= u);
        if self.session.paused && expired(self.session.paused_until_ms) {
            self.resume();
        }
        if self.session.private && expired(self.session.private_until_ms) {
            self.set_private(false, None);
        }
        if self
            .session
            .hold
            .as_ref()
            .is_some_and(|h| expired(h.until_ms))
        {
            self.resume_automations();
        }

        self.run_triggers(lib, ctx, now, &mut wake);
        let automatic = self.automatic(lib, settings, ctx, now, &mut wake);
        let wanted = self.overall(lib, settings, ctx, now, automatic, &mut wake);
        self.settle(wanted, settings, t, &mut wake);

        Decision {
            outcome: self.shown.clone(),
            since_ms: self.since_ms,
            pending: self.waiting.is_some(),
            // A deadline in the past would spin the caller.
            wake_ms: wake.map(|w: i64| w.max(t + 50)),
        }
    }

    fn run_triggers(&mut self, lib: &Library, ctx: &Context, now: &Now, wake: &mut Option<i64>) {
        let t = now.unix_ms;
        self.time_triggers(lib, ctx, now);
        self.rules
            .retain(|id, _| lib.rules.iter().any(|r| r.id == *id && r.enabled));
        for rule in lib
            .rules
            .iter()
            .filter(|r| r.enabled && r.trigger.is_some() && r.problem().is_none())
        {
            if let Some(Trigger::AtTime { minute, .. }) = rule.trigger {
                earliest(wake, now.next_minute_ms(minute));
            }
            let Some(state) = self.rules.get_mut(&rule.id) else {
                continue;
            };
            match state.fires_at {
                Some(at) if t >= at => {
                    state.fires_at = None;
                    state.quiet_until = t + i64::from(rule.cooldown_s) * 1000;
                    self.fire(&rule.action, lib);
                }
                Some(at) => earliest(wake, at),
                None => {}
            }
        }
    }

    /// Run what became due since the last look, which can be hours ago when the computer slept or
    /// the engine was not running. Of several missed moments of today only the latest counts.
    fn time_triggers(&mut self, lib: &Library, ctx: &Context, now: &Now) {
        let current = now.local_minute();
        // The first start, or a clock that was ahead and has been corrected. A change of the time
        // zone moves only the local time.
        let corrected = self.checked_ms > now.unix_ms + CLOCK_FIXED_MS;
        let unlikely = self.checked > current + CLOCK_BACK_MINUTES;
        let first = self.checked == 0 || corrected || unlikely;
        if first {
            self.checked = current - 1;
        }
        self.checked_ms = now.unix_ms;
        if first {
            self.remember_checked();
        }
        let midnight = current - i64::from(now.minute);
        let from = self.checked;
        let mut due: Vec<(i64, &Rule)> = lib
            .rules
            .iter()
            .filter(|r| r.enabled && r.problem().is_none())
            .filter_map(|r| match r.trigger {
                Some(Trigger::AtTime { minute, days }) if day_included(days, now.weekday) => {
                    Some((midnight + i64::from(minute), r))
                }
                _ => None,
            })
            .filter(|(at, _)| (from + 1..=current).contains(at))
            .collect();
        self.checked = from.max(current);
        if due.is_empty() {
            return;
        }
        self.remember_checked();
        due.sort_by_key(|(at, _)| std::cmp::Reverse(*at));
        let facts = facts(ctx, now);
        let latest = due.iter().find(|(_, r)| r.matches(&facts)).map(|d| d.0);
        for (_, rule) in due.iter().rev().filter(|(at, _)| Some(*at) == latest) {
            self.schedule(rule, ctx, now);
        }
    }

    fn fire(&mut self, action: &Action, lib: &Library) {
        // A choice for a fixed time, or until the user says so, is stronger than any automation.
        // The profile still changes underneath and appears when that choice ends.
        let held = self
            .session
            .hold
            .as_ref()
            .is_some_and(|h| h.kind != ManualHold::UntilChange);
        match action {
            Action::Activate { profile } if lib.profile(profile).is_some() => {
                self.set_base(Some(profile.clone()));
            }
            Action::RestorePrevious => {
                if let Some(p) = self
                    .session
                    .previous
                    .clone()
                    .filter(|p| lib.profile(p).is_some())
                {
                    self.set_base(Some(p));
                }
            }
            Action::Pause if !held => self.pause(None),
            _ => return,
        }
        if !held {
            self.session.hold = None;
            self.direct = true;
        }
    }

    /// What rules and applications want, ignoring the user's own choices.
    fn automatic(
        &mut self,
        lib: &Library,
        settings: &Settings,
        ctx: &Context,
        now: &Now,
        wake: &mut Option<i64>,
    ) -> Option<Outcome> {
        let t = now.unix_ms;
        let facts = facts(ctx, now);
        let mut winner = None;
        for rule in lib
            .rules
            .iter()
            .filter(|r| r.enabled && r.trigger.is_none() && r.problem().is_none())
        {
            if let Some(at) = rule.next_change_ms(&facts) {
                earliest(wake, at);
            }
            let state = self.rules.entry(rule.id.clone()).or_default();
            if !rule.matches(&facts) {
                if state.active {
                    state.quiet_until = t + i64::from(rule.cooldown_s) * 1000;
                }
                *state = RuleState {
                    quiet_until: state.quiet_until,
                    ..Default::default()
                };
                continue;
            }
            let since = *state.matching_since.get_or_insert(t);
            if !state.active {
                let ready = (since + i64::from(rule.delay_s) * 1000).max(state.quiet_until);
                if t < ready {
                    earliest(wake, ready);
                    continue;
                }
                state.active = true;
                state.started_ms = t;
            }
            if winner.is_some() {
                continue;
            }
            let profile = match &rule.action {
                Action::Activate { profile } => Some(profile.clone()),
                Action::Rotate {
                    profiles,
                    minutes,
                    order,
                } => {
                    let (index, next) = rotate(state, profiles.len(), *minutes, *order, t);
                    earliest(wake, next);
                    Some(profiles[index].clone())
                }
                _ => None,
            };
            if profile.as_ref().is_none_or(|p| lib.profile(p).is_some()) {
                winner = Some(Outcome {
                    profile,
                    reason: Reason::Rule {
                        id: rule.id.clone(),
                    },
                });
            }
        }
        winner.or_else(|| self.linked_app(lib, settings, ctx, t, wake))
    }

    fn linked_app(
        &mut self,
        lib: &Library,
        settings: &Settings,
        ctx: &Context,
        t: i64,
        wake: &mut Option<i64>,
    ) -> Option<Outcome> {
        if !settings.detection.enabled {
            self.last_app = None;
            return None;
        }
        let linked = |id: &str| {
            let app = lib.apps.iter().find(|a| a.id == id && !a.ignored)?;
            app.profile.clone().filter(|p| lib.profile(p).is_some())
        };
        let outcome = |app: &AppRef, profile| Outcome {
            profile: Some(profile),
            reason: Reason::App { id: app.id.clone() },
        };

        if settings.detection.mode == DetectionMode::Order {
            return lib.apps.iter().find_map(|app| {
                let open = ctx.active.as_deref() == Some(&app.id) || ctx.running.contains(&app.id);
                linked(&app.id).filter(|_| open).map(|p| outcome(app, p))
            });
        }

        match ctx.active.as_deref().filter(|id| linked(id).is_some()) {
            Some(id) => self.last_app = Some((id.to_owned(), None)),
            None => {
                // Stay a while: looking something up in a browser should not end "Coding".
                if let Some((id, left)) = &mut self.last_app {
                    let left = *left.get_or_insert(t);
                    let until = left + i64::from(settings.detection.linger_s) * 1000;
                    if t >= until || !ctx.running.contains(id) {
                        self.last_app = None;
                    } else {
                        earliest(wake, until);
                    }
                }
            }
        }
        let (id, _) = self.last_app.as_ref()?;
        let app = lib.apps.iter().find(|a| a.id == *id)?;
        linked(id).map(|p| outcome(app, p))
    }

    fn overall(
        &mut self,
        lib: &Library,
        settings: &Settings,
        ctx: &Context,
        now: &Now,
        automatic: Option<Outcome>,
        wake: &mut Option<i64>,
    ) -> Outcome {
        let t = now.unix_ms;
        let nothing = |reason| Outcome {
            profile: None,
            reason,
        };

        if self.session.private {
            self.session
                .private_until_ms
                .into_iter()
                .for_each(|u| earliest(wake, u));
            return nothing(Reason::Privacy);
        }
        if self.session.paused {
            self.session
                .paused_until_ms
                .into_iter()
                .for_each(|u| earliest(wake, u));
            return nothing(Reason::Paused);
        }
        if settings.idle.on_lock && ctx.locked {
            return nothing(Reason::Locked);
        }
        if settings.idle.enabled {
            let at = ctx.last_input_ms + i64::from(settings.idle.minutes) * 60_000;
            if t >= at {
                earliest(wake, t + IDLE_RECHECK_MS);
                return nothing(Reason::Idle);
            }
            earliest(wake, at);
        }

        if let Some(hold) = &mut self.session.hold {
            let current = automatic.clone().unwrap_or_default();
            let against = hold.against.get_or_insert_with(|| current.clone());
            let gone = hold
                .profile
                .as_ref()
                .is_some_and(|p| lib.profile(p).is_none());
            // The next turn of the same rotation is no change.
            let moved_on = hold.kind == ManualHold::UntilChange
                && against.reason != current.reason
                && automatic.is_some();
            if gone || moved_on {
                self.session.hold = None;
            } else {
                hold.until_ms.into_iter().for_each(|u| earliest(wake, u));
                let reason = if hold.profile.is_some() {
                    Reason::Manual
                } else {
                    Reason::Cleared
                };
                return Outcome {
                    profile: hold.profile.clone(),
                    reason,
                };
            }
        }

        let exists = |p: &Option<String>| p.clone().filter(|p| lib.profile(p).is_some());
        let base = exists(&self.session.base).map(|p| Outcome {
            profile: Some(p),
            reason: Reason::Manual,
        });
        let fallback = exists(&settings.fallback_profile).map(|p| Outcome {
            profile: Some(p),
            reason: Reason::Fallback,
        });
        let app_won = matches!(
            automatic,
            Some(Outcome {
                reason: Reason::App { .. },
                ..
            })
        );
        if settings.detection.manual_first && app_won && base.is_some() {
            return base.unwrap_or_default();
        }
        automatic.or(base).or(fallback).unwrap_or_default()
    }

    /// Apply the wanted outcome, after a delay when it comes from switching windows.
    fn settle(&mut self, wanted: Outcome, settings: &Settings, t: i64, wake: &mut Option<i64>) {
        let direct = std::mem::take(&mut self.direct);
        if wanted == self.shown {
            self.waiting = None;
            return;
        }
        let from_app = |o: &Outcome| matches!(o.reason, Reason::App { .. });
        let delay = if !direct
            && (from_app(&wanted) || from_app(&self.shown))
            && wanted.profile.is_some()
        {
            i64::from(settings.detection.delay_s) * 1000
        } else {
            0
        };
        let since = match &self.waiting {
            Some((o, since)) if *o == wanted => *since,
            _ => t,
        };
        if t < since + delay {
            earliest(wake, since + delay);
            self.waiting = Some((wanted, since));
            return;
        }
        self.waiting = None;
        if wanted.profile != self.shown.profile {
            if let Some(old) = self.shown.profile.take() {
                self.remembered.retain(|(p, ..)| *p != old);
                self.remembered.push((old, self.since_ms, t));
                if self.remembered.len() > REMEMBERED {
                    self.remembered.remove(0);
                }
            }
            let going_on = wanted.profile.is_some() && std::mem::take(&mut self.going_on);
            let resumed = self.remembered.iter().find(|(p, _, left)| {
                (!direct || going_on)
                    && Some(p) == wanted.profile.as_ref()
                    && t - left <= RESUME_WITHIN_MS
            });
            self.since_ms = resumed.map_or(t, |(_, since, _)| *since);
        }
        self.shown = wanted;
    }
}

pub fn facts<'a>(ctx: &'a Context, now: &Now) -> Facts<'a> {
    Facts {
        now: *now,
        active: ctx.active.as_deref(),
        running: &ctx.running,
        last_input_ms: ctx.last_input_ms,
        locked: ctx.locked,
        media: ctx.media,
        site: ctx.site.as_deref(),
    }
}

/// Current rotation index and the moment of the next change.
fn rotate(state: &mut RuleState, len: usize, minutes: u32, order: Order, t: i64) -> (usize, i64) {
    let every = i64::from(minutes.max(1)) * 60_000;
    let slot = (t - state.started_ms).max(0) / every;
    let index = match (order, state.slot) {
        (_, Some((s, i))) if s == slot && i < len => i,
        (Order::Sequential, _) => (slot % len as i64) as usize,
        (Order::Random, previous) => {
            let r = scramble((state.started_ms ^ slot) as u64);
            match previous {
                // Step by 1 to len-1, so the same profile never follows itself.
                Some((_, i)) if len > 1 => (i % len + 1 + (r % (len as u64 - 1)) as usize) % len,
                _ => (r % len as u64) as usize,
            }
        }
    };
    state.slot = Some((slot, index));
    (index, state.started_ms + (slot + 1) * every)
}

/// SplitMix64 finaliser. Good enough to shuffle profiles, not for secrets.
fn scramble(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9e37_79b9_7f4a_7c15);
    x = (x ^ (x >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    x ^ (x >> 31)
}

#[cfg(test)]
mod tests;
