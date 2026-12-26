//! What is accepted from the interface and from imported files. Without limits, one file could make
//! a library that is too long for a line of the protocol and lock the user out.

use presence_core::{AppRef, Library, Profile, Rule};
use serde::Serialize;
use std::io;

pub const PROFILES: usize = 10_000;
const RULES: usize = 1_000;
const APPS: usize = 2_000;
/// Names of the same application on different systems.
const KEYS: usize = 64;
/// Bytes of one profile, rule or application, as JSON.
const ENTRY: usize = 32 * 1024;
/// Half of what fits into one line, because the library is not the only thing in it.
pub const LIBRARY: usize = presence_link::INTERFACE_LINE / 2;

type Check = Result<(), &'static str>;

struct Counter {
    left: usize,
}

impl io::Write for Counter {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.left = self
            .left
            .checked_sub(bytes.len())
            .ok_or(io::ErrorKind::FileTooLarge)?;
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

fn fits(value: &impl Serialize, left: usize) -> bool {
    serde_json::to_writer(Counter { left }, value).is_ok()
}

pub fn entry(value: &impl Serialize) -> Check {
    if fits(value, ENTRY) {
        Ok(())
    } else {
        Err("an entry is too long")
    }
}

pub fn profile(p: &Profile) -> Check {
    entry(p)
}

pub fn rules(rules: &[Rule]) -> Check {
    if rules.len() > RULES {
        return Err("too many automations");
    }
    rules.iter().try_for_each(entry)
}

pub fn apps(apps: &[AppRef]) -> Check {
    if apps.len() > APPS || apps.iter().any(|a| a.keys.len() > KEYS) {
        return Err("too many applications");
    }
    apps.iter().try_for_each(entry)
}

/// Bytes as JSON.
pub fn size(value: &impl Serialize) -> usize {
    let mut counter = Counter { left: usize::MAX };
    let _ = serde_json::to_writer(&mut counter, value);
    usize::MAX - counter.left
}

pub fn library(l: &Library) -> Check {
    rules(&l.rules)?;
    apps(&l.apps)?;
    if fits(l, LIBRARY) {
        Ok(())
    } else {
        Err("the library is too large")
    }
}

/// Whether a shortcut leaves ordinary typing alone. Registered for the whole system, a plain `E`
/// would no longer reach any program.
pub fn is_shortcut(text: &str) -> bool {
    let mut parts: Vec<String> = text.split('+').map(|p| p.trim().to_lowercase()).collect();
    let key = parts.pop().unwrap_or_default();
    let function = key.strip_prefix('f').and_then(|n| n.parse::<u8>().ok());
    match parts.as_slice() {
        [] => function.is_some_and(|n| (13..=24).contains(&n)),
        all if all.iter().all(|m| m == "shift") => function.is_some_and(|n| (1..=24).contains(&n)),
        _ => true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shortcuts_need_a_modifier() {
        for good in ["Ctrl+E", "Alt+Shift+1", "F13", "Shift+F5", "Super+Space"] {
            assert!(is_shortcut(good), "{good}");
        }
        for bad in ["E", "F5", "Shift+E", "Shift+Shift+E", "", "Space", "F25"] {
            assert!(!is_shortcut(bad), "{bad}");
        }
    }

    #[test]
    fn sizes_are_limited() {
        let app = AppRef {
            id: "a".into(),
            ..Default::default()
        };
        assert!(apps(&vec![app.clone(); APPS]).is_ok());
        assert!(apps(&vec![app.clone(); APPS + 1]).is_err());
        let long = AppRef {
            name: "x".repeat(ENTRY),
            ..app
        };
        assert!(apps(&[long]).is_err());
    }
}
