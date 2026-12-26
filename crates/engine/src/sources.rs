//! Values reported by editors, browsers and the system's media controls.

use presence_core::{
    AppRef, Settings, Values, Var, activity::Playback, api::SourceInfo, apps, vars::Source,
};
use serde::Deserialize;
use std::collections::BTreeMap;

const MAX_VALUE: usize = 256;
/// Players report positions with some jitter. Smaller moves keep the old timestamps, because
/// every new timestamp is an update for Discord.
const PLAYBACK_JITTER_MS: i64 = 2_500;

/// A full report. It replaces the previous one from the same connection.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Report {
    /// The reporting window has the focus, or the media is playing.
    pub active: bool,
    pub vars: BTreeMap<String, String>,
    pub playback: Option<Playback>,
    /// Host of the page in front.
    pub site: Option<String>,
}

struct Entry {
    kind: Source,
    name: String,
    active: bool,
    values: Values,
    playback: Option<Playback>,
    site: Option<String>,
    /// Order of the last report, to pick the most recent source.
    order: u64,
    /// The user hides what this program reports, or is in private mode.
    muted: bool,
}

impl Entry {
    fn forget(&mut self) {
        (self.active, self.values, self.playback, self.site) = (false, Values::new(), None, None);
    }
}

/// What decides whether a program may report anything.
pub struct Rules<'a> {
    pub settings: &'a Settings,
    pub apps: &'a [AppRef],
    pub private: bool,
}

impl Rules<'_> {
    /// Hiding the details of an application holds whichever window is in front.
    fn mutes(&self, kind: Source, name: &str) -> bool {
        self.private
            || self
                .apps
                .iter()
                .any(|a| hides(a) && apps::is_same(kind, name, a))
    }
}

pub fn hides(app: &AppRef) -> bool {
    app.ignored || app.privacy.hide_details
}

/// Whether a site may be reported. The closest entry decides, so `gist.github.com` can be off while
/// `github.com` is on.
fn site_allowed(site: &str, sites: &BTreeMap<String, bool>) -> bool {
    let covers = |entry: &str| {
        site.strip_suffix(entry)
            .is_some_and(|rest| rest.is_empty() || rest.ends_with('.'))
    };
    sites
        .iter()
        .filter(|(entry, _)| covers(entry))
        .max_by_key(|(entry, _)| entry.len())
        .is_some_and(|(_, on)| *on)
}

#[derive(Default)]
pub struct Sources {
    entries: BTreeMap<u64, Entry>,
    clock: u64,
}

fn clean(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_control())
        .take(MAX_VALUE)
        .collect::<String>()
        .trim()
        .to_owned()
}

fn keep_steady(old: Option<i64>, new: Option<i64>) -> Option<i64> {
    match (old, new) {
        (Some(a), Some(b)) if (a - b).abs() < PLAYBACK_JITTER_MS => old,
        _ => new,
    }
}

pub fn enabled(kind: Source, s: &Settings) -> bool {
    match kind {
        Source::Editor => s.integrations.editor,
        Source::Browser => s.integrations.browser,
        Source::Media => s.integrations.media,
        Source::Detection => s.detection.enabled,
        Source::Builtin => true,
    }
}

impl Sources {
    pub fn join(&mut self, id: u64, kind: Source, name: &str) {
        let name = clean(name);
        let e = Entry {
            kind,
            name,
            active: false,
            values: Values::new(),
            playback: None,
            site: None,
            order: 0,
            muted: false,
        };
        self.entries.insert(id, e);
    }

    /// Like [`Self::join`], for a source that is not a connection. Joining again under the same
    /// name keeps what it reported.
    pub fn system(&mut self, id: u64, kind: Source, name: &str) {
        if self.entries.get(&id).is_none_or(|e| e.name != clean(name)) {
            self.join(id, kind, name);
        }
    }

    pub fn kind(&self, id: u64) -> Option<Source> {
        self.entries.get(&id).map(|e| e.kind)
    }

    /// Whether this one may report at all.
    pub fn may_report(&self, id: u64, settings: &Settings) -> bool {
        self.entries
            .get(&id)
            .is_some_and(|e| !e.muted && enabled(e.kind, settings))
    }

    pub fn leave(&mut self, id: u64) {
        self.entries.remove(&id);
    }

    /// Store a report. Anything the user has not allowed is dropped here, so it never reaches
    /// the rest of the engine.
    pub fn report(&mut self, id: u64, report: Report, settings: &Settings) {
        let Some(e) = self.entries.get_mut(&id) else {
            return;
        };
        self.clock += 1;
        e.order = self.clock;
        if e.muted || !enabled(e.kind, settings) {
            return e.forget();
        }
        let site = report
            .site
            .map(|s| clean(&s).to_lowercase())
            .filter(|s| !s.is_empty());
        let site_ok = e.kind != Source::Browser
            || site
                .as_ref()
                .is_some_and(|s| site_allowed(s, &settings.integrations.sites));
        let may_report = |v: Var| match e.kind {
            // Pages can be playing something as well.
            Source::Browser => matches!(v.source(), Source::Browser | Source::Media),
            kind => v.source() == kind,
        };
        e.active = report.active && site_ok;
        e.site = site.filter(|_| site_ok);
        e.values = report
            .vars
            .iter()
            .filter_map(|(k, v)| Var::parse(k).map(|k| (k, clean(v))))
            .filter(|(k, v)| site_ok && may_report(*k) && !v.is_empty())
            .collect();
        e.playback = report.playback.filter(|_| site_ok).map(|new| {
            let old = e.playback.unwrap_or_default();
            Playback {
                start_ms: keep_steady(old.start_ms, new.start_ms),
                end_ms: keep_steady(old.end_ms, new.end_ms),
            }
        });
    }

    /// Forget what is no longer allowed after a change of settings, applications or privacy.
    pub fn enforce(&mut self, rules: &Rules) {
        let sites = &rules.settings.integrations.sites;
        for e in self.entries.values_mut() {
            e.muted = rules.mutes(e.kind, &e.name);
            let site_off = e.site.as_ref().is_some_and(|s| !site_allowed(s, sites));
            if e.muted || site_off || !enabled(e.kind, rules.settings) {
                e.forget();
            }
        }
    }

    fn best(&self) -> Vec<&Entry> {
        let mut list: Vec<&Entry> = self.entries.values().filter(|e| e.order > 0).collect();
        list.sort_by_key(|e| std::cmp::Reverse((e.active, e.order)));
        list
    }

    /// Merged values. For each variable the active source wins, then the most recent one.
    /// An editor keeps reporting while another window is in front; a page does not.
    pub fn values(&self) -> Values {
        let mut out = Values::new();
        let mut taken: Vec<(Source, u64)> = Vec::new();
        for e in self.best() {
            if e.kind != Source::Editor && !e.active {
                continue;
            }
            for (k, v) in &e.values {
                // Never mix the file of one editor with the project of another.
                let owner = taken
                    .iter()
                    .find(|(s, _)| *s == k.source())
                    .map(|(_, o)| *o);
                if owner.is_none_or(|o| o == e.order) {
                    if owner.is_none() {
                        taken.push((k.source(), e.order));
                    }
                    out.insert(*k, v.clone());
                }
            }
        }
        out
    }

    pub fn playback(&self) -> Playback {
        self.best()
            .iter()
            .filter(|e| e.active)
            .find_map(|e| e.playback)
            .unwrap_or_default()
    }

    pub fn site(&self) -> Option<String> {
        self.best()
            .iter()
            .filter(|e| e.active)
            .find_map(|e| e.site.clone())
    }

    pub fn media_playing(&self) -> bool {
        self.entries
            .values()
            .any(|e| e.active && e.values.contains_key(&Var::Track))
    }

    pub fn list(&self, settings: &Settings) -> Vec<SourceInfo> {
        let info = |e: &Entry| SourceInfo {
            kind: e.kind,
            name: e.name.clone(),
            allowed: enabled(e.kind, settings),
            active: e.active,
        };
        self.entries.values().map(info).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn settings() -> Settings {
        let mut s = Settings::default();
        s.integrations.editor = true;
        s.integrations.browser = true;
        s.integrations.sites.insert("github.com".into(), true);
        s
    }

    fn rules(settings: &Settings) -> Rules<'_> {
        Rules {
            settings,
            apps: &[],
            private: false,
        }
    }

    fn report(json: &str) -> Report {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn nothing_is_kept_without_permission() {
        let mut s = Sources::default();
        s.join(1, Source::Editor, "Editor");
        s.report(
            1,
            report(r#"{"active":true,"vars":{"filename":"secret.txt"}}"#),
            &Settings::default(),
        );
        assert!(s.values().is_empty());
        s.report(
            1,
            report(r#"{"active":true,"vars":{"filename":"a.rs"}}"#),
            &settings(),
        );
        assert_eq!(s.values().len(), 1);
        s.enforce(&rules(&Settings::default()));
        assert!(s.values().is_empty());
    }

    #[test]
    fn sites_have_to_be_enabled_one_by_one() {
        let mut s = Sources::default();
        s.join(1, Source::Browser, "Browser");
        let page = |site: &str| {
            report(&format!(
                r#"{{"active":true,"site":"{site}","vars":{{"page":"x","track":"y"}}}}"#
            ))
        };
        s.report(1, page("mail.example"), &settings());
        assert!(s.values().is_empty() && s.site().is_none() && !s.media_playing());
        s.report(1, page("evilgithub.com"), &settings());
        assert!(s.values().is_empty());
        s.report(1, page("gist.github.com"), &settings());
        assert_eq!(
            (s.values().len(), s.site().as_deref(), s.media_playing()),
            (2, Some("gist.github.com"), true)
        );
    }

    #[test]
    fn the_closest_site_decides() {
        let sites = BTreeMap::from([
            ("github.com".to_owned(), true),
            ("gist.github.com".to_owned(), false),
        ]);
        for (site, ok) in [
            ("github.com", true),
            ("docs.github.com", true),
            ("gist.github.com", false),
            ("deep.gist.github.com", false),
            ("notgithub.com", false),
        ] {
            assert_eq!(site_allowed(site, &sites), ok, "{site}");
        }
    }

    #[test]
    fn a_source_can_only_report_its_own_variables() {
        let mut s = Sources::default();
        s.join(1, Source::Editor, "Editor");
        s.report(
            1,
            report(r#"{"active":true,"vars":{"track":"x","time":"y","bogus":"z","line":"7"}}"#),
            &settings(),
        );
        assert_eq!(s.values(), Values::from([(Var::Line, "7".into())]));
    }

    #[test]
    fn two_editors_are_never_mixed() {
        let mut s = Sources::default();
        s.join(1, Source::Editor, "A");
        s.join(2, Source::Editor, "B");
        s.report(
            1,
            report(r#"{"active":false,"vars":{"filename":"a","project":"pa"}}"#),
            &settings(),
        );
        s.report(
            2,
            report(r#"{"active":true,"vars":{"filename":"b"}}"#),
            &settings(),
        );
        assert_eq!(s.values(), Values::from([(Var::Filename, "b".into())]));
        s.leave(2);
        assert_eq!(s.values().len(), 2);
    }

    #[test]
    fn values_are_cleaned_and_bounded() {
        let mut s = Sources::default();
        s.join(1, Source::Editor, "A");
        let long = "é".repeat(5000);
        s.report(
            1,
            report(&format!(
                r#"{{"vars":{{"filename":"a\nb\u0000","language":"{long}"}}}}"#
            )),
            &settings(),
        );
        assert_eq!(s.values()[&Var::Filename], "ab");
        assert_eq!(s.values()[&Var::Language].chars().count(), MAX_VALUE);
    }

    #[test]
    fn playback_jitter_does_not_move_the_timer() {
        let mut s = Sources::default();
        s.join(1, Source::Browser, "B");
        let at = |start: i64| {
            report(&format!(
                r#"{{"active":true,"site":"github.com","playback":{{"startMs":{start},"endMs":{}}}}}"#,
                start + 60_000
            ))
        };
        s.report(1, at(100_000), &settings());
        s.report(1, at(101_000), &settings());
        assert_eq!(s.playback().start_ms, Some(100_000));
        s.report(1, at(130_000), &settings());
        assert_eq!(
            s.playback().start_ms,
            Some(130_000),
            "the user skipped ahead"
        );
    }
}
