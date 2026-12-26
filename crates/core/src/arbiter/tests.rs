use super::*;
use crate::{Profile, time::at};

struct World {
    arbiter: Arbiter,
    lib: Library,
    settings: Settings,
    ctx: Context,
    now: Now,
}

impl World {
    /// Profiles a, b, c. Figma is linked to a, VS Code to b. Detection is on.
    fn new() -> Self {
        let app = |id: &str, p: &str| AppRef {
            id: id.into(),
            profile: Some(p.into()),
            ..Default::default()
        };
        let now = at(0, 10, 0);
        Self {
            arbiter: Arbiter::default(),
            lib: Library {
                profiles: ["a", "b", "c"]
                    .map(|id| Profile {
                        id: id.into(),
                        ..Default::default()
                    })
                    .to_vec(),
                apps: vec![app("figma", "a"), app("vscode", "b")],
                ..Default::default()
            },
            settings: Settings {
                detection: crate::settings::Detection {
                    enabled: true,
                    ..Default::default()
                },
                ..Default::default()
            },
            ctx: Context {
                last_input_ms: now.unix_ms,
                ..Default::default()
            },
            now,
        }
    }

    fn rules(mut self, json: &str) -> Self {
        self.lib.rules = serde_json::from_str(json).unwrap();
        assert!(self.lib.rules.iter().all(|r| r.problem().is_none()));
        self
    }

    fn step(&mut self) -> Decision {
        self.arbiter
            .step(&self.lib, &self.settings, &self.ctx, &self.now)
    }

    fn shown(&mut self) -> String {
        self.step().outcome.profile.unwrap_or_else(|| "-".into())
    }

    fn pass(&mut self, seconds: i64) -> &mut Self {
        self.now = self.now.plus_ms(seconds * 1000);
        self
    }

    /// Let time pass the way the engine does: only waking at the requested deadlines.
    fn run(&mut self, seconds: i64) -> (String, usize) {
        let (end, mut wakes) = (self.now.unix_ms + seconds * 1000, 0);
        loop {
            let next = self.step().wake_ms.filter(|w| *w <= end);
            let Some(next) = next else { break };
            self.now = self.now.plus_ms(next - self.now.unix_ms);
            wakes += 1;
            assert!(wakes < 10_000, "spinning");
        }
        self.now = self.now.plus_ms(end - self.now.unix_ms);
        (self.shown(), wakes)
    }

    fn focus(&mut self, app: Option<&str>) -> &mut Self {
        self.ctx.active = app.map(str::to_owned);
        if let Some(a) = app
            && !self.ctx.running.iter().any(|r| r == a)
        {
            self.ctx.running.push(a.to_owned());
        }
        self
    }

    fn pick(&mut self, id: &str) -> &mut Self {
        self.arbiter
            .activate(id, self.settings.manual_hold, &self.now);
        self
    }
}

#[test]
fn nothing_is_shown_and_nothing_wakes_up_by_default() {
    let mut w = World::new();
    w.settings = Settings::default();
    let d = w.step();
    assert_eq!((d.outcome, d.wake_ms), (Outcome::default(), None));
}

#[test]
fn a_static_profile_never_wakes_the_engine() {
    let mut w = World::new();
    assert_eq!(w.pick("c").shown(), "c");
    assert_eq!(w.step().wake_ms, None);
}

#[test]
fn applications_switch_after_the_delay() {
    let mut w = World::new();
    w.focus(Some("figma"));
    let d = w.step();
    assert!(d.pending && d.outcome.profile.is_none());
    assert_eq!(d.wake_ms, Some(w.now.unix_ms + 3000));
    assert_eq!(w.run(3).0, "a");
}

#[test]
fn rapid_switching_changes_nothing_until_it_stops() {
    let mut w = World::new();
    w.focus(Some("figma")).run(5);
    for i in 0..40 {
        w.focus(Some(if i % 2 == 0 { "vscode" } else { "figma" }))
            .pass(1);
        assert_eq!(w.shown(), "a");
    }
    assert_eq!(w.focus(Some("vscode")).run(3).0, "b");
}

#[test]
fn unknown_applications_linger_then_release() {
    let mut w = World::new();
    w.pick("c").step();
    w.arbiter.resume_automations();
    w.focus(Some("figma")).run(5);
    assert_eq!(w.focus(None).run(100).0, "a");
    assert_eq!(w.run(30).0, "c");
}

#[test]
fn closing_the_application_ends_the_linger() {
    let mut w = World::new();
    w.focus(Some("figma")).run(5);
    w.focus(None);
    w.ctx.running.clear();
    assert_eq!(w.run(1).0, "-");
}

#[test]
fn coming_back_soon_continues_the_timer() {
    let mut w = World::new();
    w.focus(Some("figma")).run(5);
    let since = w.step().since_ms;
    w.pass(600).focus(Some("vscode")).run(60);
    assert_ne!(w.step().since_ms, since);
    w.focus(Some("figma")).run(10);
    assert_eq!(w.step().since_ms, since);
    // After a longer absence it starts again.
    w.focus(Some("vscode")).run(600);
    w.focus(Some("figma")).run(10);
    assert_ne!(w.step().since_ms, since);
}

#[test]
fn an_update_continues_the_timer_and_a_normal_start_does_not() {
    let since_after = |updated: bool, seconds: i64| {
        let mut w = World::new();
        let before = w.pick("c").step().since_ms;
        w.pass(3600).step();
        w.arbiter.leave(&w.now);
        let session = serde_json::to_string(w.arbiter.session()).unwrap();
        w.arbiter = Arbiter::new(serde_json::from_str(&session).unwrap());
        if updated {
            w.arbiter.go_on();
        }
        let d = w.pass(seconds).step();
        assert_eq!(d.outcome.profile.as_deref(), Some("c"));
        // Only the first profile goes on. Picking another one starts its time as always.
        let picked = w.pass(5).pick("a").step().since_ms;
        assert_eq!(picked, w.now.unix_ms);
        d.since_ms - before
    };
    assert_eq!(since_after(true, 6), 0);
    assert_eq!(since_after(false, 6), 3_606_000);
    assert_eq!(since_after(true, 600), 4_200_000, "not after a long while");
}

#[test]
fn a_manual_pick_wins_until_the_context_changes() {
    let mut w = World::new();
    w.focus(Some("figma")).run(5);
    assert_eq!(w.pick("c").shown(), "c", "immediately");
    assert_eq!(w.run(3600).0, "c");
    assert_eq!(w.focus(Some("vscode")).run(5).0, "b");
}

#[test]
fn a_manual_pick_can_last_for_a_time_or_until_resumed() {
    let mut w = World::new();
    w.settings.manual_hold = ManualHold::Minutes { minutes: 30 };
    w.focus(Some("figma")).run(5);
    w.pick("c");
    assert_eq!(w.focus(Some("vscode")).run(29 * 60).0, "c");
    assert_eq!(w.run(60).0, "b");

    w.settings.manual_hold = ManualHold::UntilResumed;
    w.pick("c");
    assert_eq!(w.focus(Some("figma")).run(9999).0, "c");
    w.arbiter.resume_automations();
    assert_eq!(w.shown(), "a");
}

#[test]
fn manual_first_keeps_applications_out() {
    let mut w = World::new();
    w.settings.detection.manual_first = true;
    w.pick("c").step();
    w.arbiter.resume_automations();
    assert_eq!(w.focus(Some("figma")).run(10).0, "c");
}

#[test]
fn clear_hides_everything_until_the_context_changes() {
    let mut w = World::new();
    w.focus(Some("figma")).run(5);
    w.arbiter.clear(&w.settings, &w.now);
    assert_eq!(
        w.step().outcome,
        Outcome {
            profile: None,
            reason: Reason::Cleared
        }
    );
    assert_eq!(w.run(600).0, "-");
    assert_eq!(w.focus(Some("vscode")).run(5).0, "b");
}

#[test]
fn privacy_beats_everything_and_can_expire() {
    let mut w = World::new().rules(r#"[{"id":"r","action":{"type":"activate","profile":"a"}}]"#);
    let until = w.now.unix_ms + 600_000;
    w.arbiter.set_private(true, Some(until));
    w.pick("b");
    assert_eq!(w.step().outcome.reason, Reason::Privacy);
    assert_eq!(w.run(599).0, "-");
    assert_ne!(w.run(1).0, "-");
}

#[test]
fn privacy_survives_a_restart() {
    let mut w = World::new();
    w.pick("b");
    w.arbiter.set_private(true, None);
    w.arbiter = Arbiter::new(w.arbiter.session().clone());
    assert_eq!(w.step().outcome.reason, Reason::Privacy);
    w.arbiter.set_private(false, None);
    assert_eq!(w.shown(), "b");
}

#[test]
fn pause_can_be_timed() {
    let mut w = World::new();
    w.pick("b");
    w.arbiter.pause(Some(w.now.unix_ms + 60_000));
    assert_eq!(w.step().outcome.reason, Reason::Paused);
    assert_eq!(w.run(60).0, "b");
}

#[test]
fn idle_pauses_and_input_resumes() {
    let mut w = World::new();
    w.settings.idle = crate::settings::Idle {
        enabled: true,
        minutes: 10,
        on_lock: true,
    };
    w.pick("b");
    assert_eq!(w.shown(), "b");
    let (shown, wakes) = w.run(10 * 60);
    assert_eq!(
        (shown.as_str(), wakes),
        ("-", 1),
        "one timer for ten idle minutes"
    );
    w.ctx.last_input_ms = w.now.unix_ms;
    assert_eq!(w.run(5).0, "b");
    w.ctx.locked = true;
    assert_eq!(w.step().outcome.reason, Reason::Locked);
}

#[test]
fn the_first_matching_rule_wins_and_letting_go_restores() {
    let mut w = World::new().rules(
        r#"[{"id":"1","conditions":[{"type":"appActive","app":"blender"}],"action":{"type":"activate","profile":"a"}},
            {"id":"2","conditions":[{"type":"timeBetween","from":600,"to":660,"days":0}],"action":{"type":"activate","profile":"b"}}]"#,
    );
    w.settings.detection.enabled = false;
    w.pick("c").step();
    w.arbiter.resume_automations();
    assert_eq!(w.shown(), "b");
    assert_eq!(w.focus(Some("blender")).shown(), "a");
    assert_eq!(w.focus(None).shown(), "b");
    assert_eq!(w.run(3600).0, "c", "the window ends at 11:00");
}

#[test]
fn delays_need_a_continuous_match_and_cooldowns_hold_back() {
    let mut w = World::new().rules(
        r#"[{"id":"1","delayS":10,"cooldownS":60,"conditions":[{"type":"mediaPlaying"}],"action":{"type":"activate","profile":"a"}}]"#,
    );
    w.ctx.media = true;
    assert_eq!(w.run(9).0, "-");
    w.ctx.media = false;
    w.step();
    w.ctx.media = true;
    assert_eq!(w.run(9).0, "-", "the interruption restarted the delay");
    assert_eq!(w.run(1).0, "a");
    w.ctx.media = false;
    assert_eq!(w.shown(), "-");
    w.ctx.media = true;
    assert_eq!(w.run(59).0, "-");
    assert_eq!(w.run(1).0, "a");
}

#[test]
fn a_scheduled_profile_runs_once_a_day() {
    let mut w = World::new().rules(
        r#"[{"id":"1","trigger":{"type":"atTime","minute":720,"days":0},"action":{"type":"activate","profile":"a"}}]"#,
    );
    w.pick("c");
    assert_eq!(w.run(2 * 3600 - 1).0, "c");
    assert_eq!(w.run(1).0, "a");
    // Picking something else in the same minute sticks.
    w.pick("b");
    assert_eq!(w.run(20).0, "b");
    let (shown, wakes) = w.run(24 * 3600);
    assert_eq!(shown, "a");
    assert!(wakes <= 3, "{wakes} wake-ups for one scheduled time");
}

const NOON: &str = r#"[{"id":"1","trigger":{"type":"atTime","minute":720,"days":0},"action":{"type":"activate","profile":"a"}},
    {"id":"2","trigger":{"type":"atTime","minute":780,"days":0},"action":{"type":"activate","profile":"b"}}]"#;

#[test]
fn a_time_missed_while_asleep_is_caught_up_once() {
    let mut w = World::new().rules(NOON);
    w.pick("c");
    assert_eq!(w.shown(), "c");
    // Asleep from 10:00 to 12:30, then from 12:31 to 15:00.
    assert_eq!(w.pass(150 * 60).shown(), "a");
    w.pick("c").step();
    assert_eq!(w.pass(149 * 60).shown(), "b");
    w.pick("c").step();
    assert_eq!(w.pass(3600).shown(), "c", "nothing is due any more");

    // Asleep over both: only the later one counts.
    let mut w = World::new().rules(NOON);
    w.pick("c").step();
    assert_eq!(w.pass(5 * 3600).shown(), "b");
    assert_eq!(w.arbiter.session.previous.as_deref(), Some("c"));
}

#[test]
fn a_restart_neither_repeats_nor_misses_a_time() {
    let restart = |w: &mut World| w.arbiter = Arbiter::new(w.arbiter.session().clone());
    let mut w = World::new().rules(NOON);
    w.pick("c").step();
    assert_eq!(w.pass(2 * 3600).shown(), "a");
    w.pick("c").step();
    restart(&mut w);
    assert_eq!(w.shown(), "c", "ran already");
    restart(&mut w);
    assert_eq!(
        w.pass(2 * 3600).shown(),
        "b",
        "due while the engine was off"
    );
}

#[test]
fn a_new_rule_does_not_run_for_a_time_that_has_passed() {
    let mut w = World::new();
    w.pick("c").step();
    w.pass(4 * 3600).step();
    w = w.rules(NOON);
    w.arbiter.rules_changed();
    assert_eq!(w.shown(), "c");
    assert_eq!(w.pass(60).shown(), "c");
    // Neither after a restart.
    w.arbiter = Arbiter::new(w.arbiter.session().clone());
    assert_eq!(w.shown(), "c");
}

#[test]
fn a_corrected_clock_does_not_stop_time_triggers() {
    let mut w = World::new().rules(NOON);
    w.pick("c").step();
    let right = w.now;
    w.pass(400 * 86_400).step();
    w.now = right;
    w.pick("c").step();
    assert_eq!(w.pass(2 * 3600).shown(), "a");
}

#[test]
fn a_clock_that_was_hours_ahead_repeats_those_hours() {
    let mut w = World::new().rules(NOON);
    w.pick("c").step();
    let right = w.now;
    w.pass(4 * 3600).step();
    w.now = right;
    w.pick("c").step();
    assert_eq!(w.pass(2 * 3600 + 60).shown(), "a", "noon is still to come");
}

#[test]
fn travelling_does_not_repeat_a_time() {
    let mut w = World::new().rules(NOON);
    w.pass(4 * 3600).step();
    w.pick("c").step();
    // Only the local time goes back.
    w.pass(60);
    w.now.minute -= 180;
    w.step();
    assert_eq!(w.pass(2 * 3600).shown(), "c");
}

#[test]
fn a_fixed_choice_is_stronger_than_triggers_and_survives_a_restart() {
    let mut w = World::new().rules(NOON);
    let now = w.now;
    w.arbiter
        .activate("c", ManualHold::Minutes { minutes: 180 }, &now);
    w.step();
    assert_eq!(w.pass(2 * 3600).shown(), "c", "held for three hours");
    w.arbiter = Arbiter::new(w.arbiter.session().clone());
    assert_eq!(w.shown(), "c");
    assert!(w.arbiter.holding());
    assert_eq!(w.pass(3600).shown(), "b", "the rule applies afterwards");

    // What was cleared by hand stays cleared, also after a restart with an application in front.
    let mut w = World::new();
    w.ctx.active = Some("figma".into());
    w.step();
    assert_eq!(w.run(10).0, "a");
    w.arbiter.clear(&w.settings, &w.now);
    assert_eq!(w.shown(), "-");
    w.arbiter = Arbiter::new(w.arbiter.session().clone());
    assert_eq!(w.run(60).0, "-");
}

#[test]
fn closing_an_application_can_restore_the_previous_profile() {
    let mut w = World::new().rules(
        r#"[{"id":"1","trigger":{"type":"appClosed","app":"obs"},"action":{"type":"restorePrevious"}}]"#,
    );
    w.settings.detection.enabled = false;
    w.pick("a").step();
    w.pick("b").step();
    w.arbiter.app_event(true, "obs", &w.lib, &w.ctx, &w.now);
    assert_eq!(w.shown(), "b");
    w.arbiter.app_event(false, "obs", &w.lib, &w.ctx, &w.now);
    assert_eq!(w.shown(), "a");
}

#[test]
fn rotation_wakes_once_per_change() {
    let mut w = World::new().rules(
        r#"[{"id":"1","action":{"type":"rotate","profiles":["a","b","c"],"minutes":5,"order":"sequential"}}]"#,
    );
    assert_eq!(w.shown(), "a");
    assert_eq!(w.run(300), ("b".into(), 1));
    assert_eq!(w.run(300), ("c".into(), 1));
    assert_eq!(w.run(300), ("a".into(), 1));
}

#[test]
fn random_rotation_never_repeats_and_reaches_everything() {
    let mut w = World::new().rules(
        r#"[{"id":"1","action":{"type":"rotate","profiles":["a","b","c"],"minutes":1,"order":"random"}}]"#,
    );
    let mut seen = vec![w.shown()];
    for _ in 0..60 {
        let next = w.run(60).0;
        assert_ne!(Some(&next), seen.last());
        seen.push(next);
    }
    for p in ["a", "b", "c"] {
        assert!(seen.iter().any(|s| s == p));
    }
}

#[test]
fn priority_order_mode_uses_the_users_list() {
    let mut w = World::new();
    w.settings.detection.mode = DetectionMode::Order;
    w.focus(Some("figma")).focus(Some("vscode"));
    assert_eq!(
        w.run(5).0,
        "a",
        "Figma is first in the list, although VS Code is in front"
    );
}

#[test]
fn missing_profiles_are_skipped() {
    let mut w = World::new().rules(r#"[{"id":"1","action":{"type":"activate","profile":"gone"}}]"#);
    w.settings.fallback_profile = Some("c".into());
    assert_eq!(
        w.step().outcome,
        Outcome {
            profile: Some("c".into()),
            reason: Reason::Fallback
        }
    );
    w.pick("b").step();
    w.lib.remove_profile("b");
    w.arbiter.forget("b");
    assert_eq!(w.shown(), "c");
}

#[test]
fn a_clock_moved_backwards_does_not_spin_or_panic() {
    let mut w = World::new().rules(
        r#"[{"id":"1","action":{"type":"rotate","profiles":["a","b"],"minutes":5,"order":"random"}}]"#,
    );
    w.step();
    w.now = w.now.plus_ms(-7_200_000);
    let d = w.step();
    assert!(d.wake_ms.unwrap() > w.now.unix_ms);
}
