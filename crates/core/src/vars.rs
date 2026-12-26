use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

macro_rules! vars {
    ($($variant:ident $name:literal $source:ident $sensitive:literal $example:literal,)*) => {
        /// Every variable that can appear in a text field.
        #[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
        #[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
        #[serde(rename_all = "camelCase")]
        pub enum Var { $($variant,)* }

        impl Var {
            pub const ALL: &'static [Var] = &[$(Var::$variant,)*];
            pub fn name(self) -> &'static str { match self { $(Var::$variant => $name,)* } }
            /// Where the value comes from. A variable is offered only while that source is authorised.
            pub fn source(self) -> Source { match self { $(Var::$variant => Source::$source,)* } }
            /// Sensitive variables stay unavailable until the user enables each one.
            pub fn sensitive(self) -> bool { match self { $(Var::$variant => $sensitive,)* } }
            pub fn example(self) -> &'static str { match self { $(Var::$variant => $example,)* } }
            pub fn parse(name: &str) -> Option<Var> { match name { $($name => Some(Var::$variant),)* _ => None } }
        }
    };
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub enum Source {
    /// Clock and profile. Always available.
    Builtin,
    /// The foreground application. Needs application detection.
    Detection,
    Editor,
    Browser,
    Media,
}

vars! {
    Activity    "activity"    Builtin   false "Linear algebra",
    Profile     "profile"     Builtin   false "Studying",
    Elapsed     "elapsed"     Builtin   false "1h 24m",
    Remaining   "remaining"   Builtin   false "36m",
    Time        "time"        Builtin   false "14:30",
    Date        "date"        Builtin   false "2027-01-15",
    Weekday     "weekday"     Builtin   false "Friday",
    Application "application" Detection false "Blender",
    Project     "project"     Editor    true  "presence-studio",
    Workspace   "workspace"   Editor    true  "Tools",
    Filename    "filename"    Editor    true  "arbiter.rs",
    Language    "language"    Editor    false "Rust",
    Line        "line"        Editor    false "128",
    Editing     "editing"     Editor    false "Editing",
    Website     "website"     Browser   true  "GitHub",
    Page        "page"        Browser   true  "Pull request #42",
    Track       "track"       Media     false "Weightless",
    Artist      "artist"      Media     false "Marconi Union",
    Album       "album"       Media     false "Ambient Transmissions",
}

pub type Values = BTreeMap<Var, String>;

#[derive(Debug, PartialEq, Eq)]
enum Part<'a> {
    Text(&'a str),
    Var {
        var: Option<Var>,
        name: &'a str,
        fallback: Option<&'a str>,
    },
}

/// Split `text` into literals and `{name}` or `{name|fallback}` references.
/// `{{` and `}}` are literal braces. An unclosed brace is literal text.
fn parts(text: &str) -> Vec<Part<'_>> {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let (mut start, mut i) = (0, 0);
    while i < bytes.len() {
        let doubled = bytes.get(i + 1) == Some(&bytes[i]);
        match bytes[i] {
            b'{' | b'}' if doubled => {
                // Keep the first brace of the pair, skip the second.
                out.push(Part::Text(&text[start..=i]));
                i += 2;
                start = i;
            }
            b'{' => match text[i + 1..].find(['{', '}']).map(|n| i + 1 + n) {
                Some(end) if bytes[end] == b'}' => {
                    if i > start {
                        out.push(Part::Text(&text[start..i]));
                    }
                    let inner = &text[i + 1..end];
                    let (name, fallback) = inner
                        .split_once('|')
                        .map_or((inner, None), |(n, f)| (n, Some(f)));
                    out.push(Part::Var {
                        var: Var::parse(name.trim()),
                        name: name.trim(),
                        fallback,
                    });
                    i = end + 1;
                    start = i;
                }
                _ => i += 1,
            },
            _ => i += 1,
        }
    }
    if start < text.len() {
        out.push(Part::Text(&text[start..]));
    }
    out
}

/// Variables referenced by `text`, in order, plus any unknown names.
pub fn references(text: &str) -> (Vec<Var>, Vec<String>) {
    let (mut known, mut unknown) = (Vec::new(), Vec::new());
    for part in parts(text) {
        match part {
            Part::Var { var: Some(v), .. } if !known.contains(&v) => known.push(v),
            Part::Var {
                var: None, name, ..
            } => unknown.push(name.to_owned()),
            _ => {}
        }
    }
    (known, unknown)
}

/// Fill in the variables of `text`.
///
/// A missing value uses the inline fallback, then the user's fallback for that variable. With
/// neither, the whole text is dropped: showing half a sentence or an invented value is worse
/// than showing nothing. The missing variables are reported so the interface can explain why.
pub fn render(text: &str, values: &Values, fallbacks: &Values) -> (Option<String>, Vec<Var>) {
    let mut out = String::with_capacity(text.len());
    let (mut missing, mut dropped) = (Vec::new(), false);
    for part in parts(text) {
        match part {
            Part::Text(t) => out.push_str(t),
            Part::Var { var: None, .. } => dropped = true,
            Part::Var {
                var: Some(var),
                fallback,
                ..
            } => match values.get(&var).filter(|v| !v.trim().is_empty()) {
                Some(v) => out.push_str(v.trim()),
                None => {
                    missing.push(var);
                    match fallback.or(fallbacks.get(&var).map(String::as_str)) {
                        Some(f) => out.push_str(f),
                        None => dropped = true,
                    }
                }
            },
        }
    }
    let text = out.trim();
    (
        (!dropped && !text.is_empty()).then(|| text.to_owned()),
        missing,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn values(pairs: &[(Var, &str)]) -> Values {
        pairs.iter().map(|(k, v)| (*k, (*v).to_owned())).collect()
    }

    #[test]
    fn fills_values_and_keeps_unicode() {
        let v = values(&[(Var::Filename, "main.rs"), (Var::Line, "12")]);
        let (text, missing) = render("Éditer {filename} — Line {line}", &v, &Values::new());
        assert_eq!(text.as_deref(), Some("Éditer main.rs — Line 12"));
        assert!(missing.is_empty());
    }

    #[test]
    fn missing_value_drops_the_whole_text() {
        let (text, missing) = render("Editing {filename}", &Values::new(), &Values::new());
        assert_eq!((text, missing), (None, vec![Var::Filename]));
    }

    #[test]
    fn inline_fallback_beats_the_global_one() {
        let global = values(&[(Var::Filename, "a file")]);
        assert_eq!(
            render("In {filename|something}", &Values::new(), &global)
                .0
                .unwrap(),
            "In something"
        );
        assert_eq!(
            render("In {filename}", &Values::new(), &global).0.unwrap(),
            "In a file"
        );
        // An empty fallback removes only the variable.
        assert_eq!(
            render("Coding {filename|}", &Values::new(), &global)
                .0
                .unwrap(),
            "Coding"
        );
    }

    #[test]
    fn blank_values_count_as_missing() {
        assert_eq!(
            render("{track}", &values(&[(Var::Track, "  ")]), &Values::new()).0,
            None
        );
    }

    #[test]
    fn braces_can_be_literal() {
        let v = values(&[(Var::Time, "10:00")]);
        for (input, want) in [
            ("{{time}}", "{time}"),
            ("a { b", "a { b"),
            ("{time", "{time"),
            ("{ {time}", "{ 10:00"),
            ("}} {time}", "} 10:00"),
        ] {
            assert_eq!(
                render(input, &v, &Values::new()).0.as_deref(),
                Some(want),
                "{input}"
            );
        }
    }

    #[test]
    fn unknown_names_are_reported_and_never_shown() {
        assert_eq!(
            references("{file} {line} {line}"),
            (vec![Var::Line], vec!["file".to_owned()])
        );
        assert_eq!(render("{file}", &Values::new(), &Values::new()).0, None);
    }

    #[test]
    fn names_round_trip() {
        for v in Var::ALL {
            assert_eq!(Var::parse(v.name()), Some(*v));
            assert_eq!(
                serde_json::to_string(v).unwrap(),
                format!("\"{}\"", v.name())
            );
        }
    }
}
