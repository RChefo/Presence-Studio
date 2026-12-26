use crate::{Activity, AppRef, Rule};
use serde::{Deserialize, Deserializer, Serialize, de::DeserializeOwned};
use std::collections::BTreeMap;

pub const LIBRARY_VERSION: u32 = 1;

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase", default)]
pub struct Profile {
    pub id: String,
    pub name: String,
    /// Name of an icon from the interface's set.
    pub icon: String,
    /// Name of a colour from the interface's set.
    pub color: String,
    pub category: String,
    pub favorite: bool,
    /// Global shortcut, such as `Ctrl+Alt+1`. Empty means none.
    pub shortcut: String,
    /// Value of `{activity}`.
    pub subject: String,
    pub activity: Activity,
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub created_ms: i64,
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub updated_ms: i64,
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub used_ms: i64,
}

/// Read a list entry by entry. One entry that this version does not understand must not take the
/// others with it.
fn each<'de, D: Deserializer<'de>, T: DeserializeOwned>(d: D) -> Result<Vec<T>, D::Error> {
    let raw = Vec::<serde_json::Value>::deserialize(d)?;
    Ok(raw
        .into_iter()
        .filter_map(|v| serde_json::from_value(v).ok())
        .collect())
}

/// The same for entries with names.
fn each_named<'de, D: Deserializer<'de>, T: DeserializeOwned>(
    d: D,
) -> Result<BTreeMap<String, T>, D::Error> {
    let raw = BTreeMap::<String, serde_json::Value>::deserialize(d)?;
    Ok(raw
        .into_iter()
        .filter_map(|(k, v)| Some((k, serde_json::from_value(v).ok()?)))
        .collect())
}

/// Everything the user has made.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase", default)]
pub struct Library {
    pub version: u32,
    #[serde(deserialize_with = "each")]
    pub profiles: Vec<Profile>,
    /// In priority order.
    #[serde(deserialize_with = "each")]
    pub rules: Vec<Rule>,
    /// Applications the user has linked, ignored or restricted, in priority order.
    #[serde(deserialize_with = "each")]
    pub apps: Vec<AppRef>,
    /// Unsaved edits by profile.
    #[serde(deserialize_with = "each_named")]
    pub drafts: BTreeMap<String, Activity>,
    #[serde(deserialize_with = "each")]
    pub favorite_templates: Vec<String>,
}

/// A deleted profile and what referred to it, so that deleting can be undone.
#[derive(Clone, Debug)]
pub struct Removed {
    pub profile: Profile,
    at: usize,
    draft: Option<Activity>,
    apps: Vec<String>,
    /// Rules as they were before, with what the removal made of them.
    rules: Vec<(Rule, Rule)>,
}

impl Library {
    pub fn profile(&self, id: &str) -> Option<&Profile> {
        self.profiles.iter().find(|p| p.id == id)
    }

    /// Remove a profile and every reference to it. Rules that would do nothing are switched off
    /// and kept, so the user can point them somewhere else.
    pub fn remove_profile(&mut self, id: &str) -> Option<Removed> {
        use crate::Action::*;
        let at = self.profiles.iter().position(|p| p.id == id)?;
        let draft = self.drafts.remove(id);
        let mut apps = Vec::new();
        for app in &mut self.apps {
            if app.profile.as_deref() == Some(id) {
                app.profile = None;
                apps.push(app.id.clone());
            }
        }
        let mut rules = Vec::new();
        for rule in &mut self.rules {
            let before = rule.clone();
            match &mut rule.action {
                Activate { profile } if profile == id => profile.clear(),
                Rotate { profiles, .. } => profiles.retain(|p| p != id),
                _ => {}
            }
            if *rule != before {
                if rule.problem().is_some() {
                    rule.enabled = false;
                }
                rules.push((before, rule.clone()));
            }
        }
        Some(Removed {
            profile: self.profiles.remove(at),
            at,
            draft,
            apps,
            rules,
        })
    }

    /// Undo [`Self::remove_profile`]. What the user has changed in the meantime stays.
    pub fn restore(&mut self, r: Removed) {
        let id = r.profile.id.clone();
        if self.profile(&id).is_some() {
            return;
        }
        for app in &mut self.apps {
            if app.profile.is_none() && r.apps.contains(&app.id) {
                app.profile = Some(id.clone());
            }
        }
        for (before, after) in r.rules {
            if let Some(rule) = self.rules.iter_mut().find(|x| **x == after) {
                *rule = before;
            }
        }
        if let Some(draft) = r.draft {
            self.drafts.insert(id, draft);
        }
        let at = r.at.min(self.profiles.len());
        self.profiles.insert(at, r.profile);
    }

    /// Repair a library from disk or from an import: unique, non-empty profile identifiers.
    pub fn sanitise(&mut self) {
        let mut seen = std::collections::HashSet::new();
        self.profiles
            .retain(|p| !p.id.is_empty() && seen.insert(p.id.clone()));
        self.drafts.retain(|id, _| seen.contains(id));
        let mut rules = std::collections::HashSet::new();
        self.rules
            .retain(|r| !r.id.is_empty() && rules.insert(r.id.clone()));
        let mut apps = std::collections::HashSet::new();
        self.apps
            .retain(|a| !a.id.is_empty() && apps.insert(a.id.clone()));
        self.version = LIBRARY_VERSION;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Action;

    #[test]
    fn removing_a_profile_leaves_no_dangling_reference() {
        let mut lib: Library = serde_json::from_str(
            r#"{"profiles":[{"id":"a"},{"id":"b"}],
                "apps":[{"id":"figma","profile":"a"}],"drafts":{"a":{}},
                "rules":[{"id":"1","trigger":{"type":"appOpened","app":"x"},"action":{"type":"activate","profile":"a"}},
                         {"id":"2","action":{"type":"rotate","profiles":["a","b","b"],"minutes":5,"order":"random"}}]}"#,
        )
        .unwrap();
        assert!(lib.remove_profile("a").is_some() && lib.remove_profile("a").is_none());
        assert_eq!((lib.apps[0].profile.as_ref(), lib.drafts.len()), (None, 0));
        assert!(!lib.rules[0].enabled && lib.rules[1].enabled);
        assert!(
            matches!(&lib.rules[1].action, Action::Rotate { profiles, .. } if profiles.len() == 2)
        );
    }

    #[test]
    fn a_removed_profile_comes_back_with_everything() {
        let mut lib: Library = serde_json::from_str(
            r#"{"version":1,"profiles":[{"id":"a"},{"id":"b"},{"id":"c"}],
                "apps":[{"id":"figma","profile":"b"},{"id":"zed","profile":"b"}],
                "drafts":{"b":{"details":"unsaved"}},
                "rules":[{"id":"1","trigger":{"type":"appOpened","app":"x"},"action":{"type":"activate","profile":"b"}},
                         {"id":"2","action":{"type":"rotate","profiles":["a","b","c"],"minutes":5,"order":"random"}}]}"#,
        )
        .unwrap();
        let before = lib.clone();
        let removed = lib.remove_profile("b").unwrap();
        lib.restore(removed);
        assert_eq!(lib, before);

        // The user has pointed one application elsewhere in the meantime.
        let removed = lib.remove_profile("b").unwrap();
        lib.apps[0].profile = Some("a".into());
        lib.restore(removed);
        assert_eq!(lib.apps[0].profile.as_deref(), Some("a"));
        assert_eq!(lib.apps[1].profile.as_deref(), Some("b"));
    }

    #[test]
    fn one_unknown_entry_does_not_take_the_others_with_it() {
        let lib: Library = serde_json::from_str(
            r#"{"profiles":[{"id":"a"},{"id":7},{"id":"b"}],
                "rules":[{"id":"1","action":{"type":"fromTheFuture"}},{"id":"2","action":{"type":"pause"}}]}"#,
        )
        .unwrap();
        assert_eq!((lib.profiles.len(), lib.rules.len()), (2, 1));
    }

    #[test]
    fn sanitise_drops_duplicates() {
        let mut lib: Library =
            serde_json::from_str(r#"{"profiles":[{"id":"a","name":"1"},{"id":"a","name":"2"},{"id":""}],"drafts":{"zz":{}}}"#).unwrap();
        lib.sanitise();
        assert_eq!(
            (
                lib.profiles.len(),
                lib.profiles[0].name.as_str(),
                lib.drafts.len()
            ),
            (1, "1", 0)
        );
    }
}
