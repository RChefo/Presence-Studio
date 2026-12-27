use crate::text;
use presence_core::{
    Library, Reason,
    api::{Connection, State},
};
use presence_platform::{Item, TrayModel, TrayState};

/// Profiles listed directly in the menu. The rest go into a submenu.
const DIRECT: usize = 8;
/// Windows cuts tooltips at 127 characters.
const TOOLTIP: usize = 120;

fn short(name: &str) -> String {
    let name = if name.trim().is_empty() {
        text::UNTITLED
    } else {
        name.trim()
    };
    if name.chars().count() <= 40 {
        name.to_owned()
    } else {
        name.chars().take(39).chain(['…']).collect()
    }
}

fn connection(c: &Connection) -> &'static str {
    match c {
        Connection::NoAppId => "Discord application ID needed",
        Connection::Searching => "Waiting for Discord",
        Connection::Connecting => "Connecting to Discord",
        Connection::Connected { .. } => "Connected to Discord",
        Connection::SignedOut => "Discord is signed out",
        Connection::AppIdRefused => "Discord did not accept the connection",
        Connection::Outdated => "Discord needs a newer version of this app",
    }
}

pub fn model(state: &State, lib: &Library) -> TrayModel {
    let connected = matches!(state.connection, Connection::Connected { .. });
    let active = state.profile.as_deref().and_then(|id| lib.profile(id));
    let headline = match (&state.reason, active) {
        (Reason::Privacy, _) => text::PRIVACY.to_owned(),
        (Reason::Paused, _) => "Paused".to_owned(),
        (Reason::Idle, _) => "Hidden while you are away".to_owned(),
        (Reason::Locked, _) => "Hidden while locked".to_owned(),
        (_, Some(p)) => short(&p.name),
        _ => text::NOTHING.to_owned(),
    };
    let tray = match () {
        _ if state.private => TrayState::Private,
        _ if !connected => TrayState::Offline,
        _ if active.is_some() => TrayState::Live,
        _ => TrayState::Quiet,
    };

    let action = |id: &str, label: &str, enabled| Item::Action {
        id: id.into(),
        label: label.into(),
        enabled,
    };
    let mut items = vec![
        action("status", &headline, false),
        action("connection", connection(&state.connection), false),
        Item::Separator,
    ];

    let mut order: Vec<_> = lib.profiles.iter().collect();
    order.sort_by_key(|p| std::cmp::Reverse((p.favorite, p.used_ms)));
    let entry = |p: &presence_core::Profile| Item::Check {
        id: format!("profile:{}", p.id),
        label: short(&p.name),
        on: Some(&p.id) == state.profile.as_ref(),
    };
    items.extend(order.iter().take(DIRECT).map(|p| entry(p)));
    if order.len() > DIRECT {
        // Menus with thousands of entries are unusable and slow to build.
        let rest = order[DIRECT..].iter().take(40).map(|p| entry(p)).collect();
        items.push(Item::Group {
            label: text::PROFILES.into(),
            items: rest,
        });
    }
    if !order.is_empty() {
        items.push(Item::Separator);
    }

    if state.holding && !lib.rules.is_empty() {
        items.push(action("automatic", text::AUTOMATIC, true));
    }
    items.push(if state.paused {
        action("resume", text::RESUME, true)
    } else {
        action("pause", text::PAUSE, true)
    });
    items.push(Item::Check {
        id: "privacy".into(),
        label: text::PRIVACY.into(),
        on: state.private,
    });
    items.push(action("clear", text::CLEAR, active.is_some()));
    items.push(Item::Separator);
    items.push(action("open", text::OPEN, true));
    items.push(action("settings", text::SETTINGS, true));
    items.push(match &state.update {
        Some(u) => action("updates", &format!("Update to {}…", u.version), true),
        None => action("check-updates", text::UPDATES, true),
    });
    items.push(Item::Separator);
    items.push(action("quit", text::QUIT, true));

    let update = state.update.as_ref();
    let update = update.map_or(String::new(), |u| {
        format!("\nVersion {} is available", u.version)
    });
    let tooltip: String = format!("{headline}\n{}{update}", connection(&state.connection))
        .chars()
        .take(TOOLTIP)
        .collect();
    TrayModel {
        state: tray,
        tooltip,
        items,
    }
}

type Ink = [f32; 3];
const PICTURE: Ink = [255.0, 101.0, 65.0];
const LIVE: Ink = [255.0, 207.0, 84.0];
const CORE: Ink = [53.0, 32.0, 64.0];
const DIM: Ink = [146.0, 142.0, 152.0];

/// The mark in four states that differ in shape, not only in colour: a picture with a round place
/// cut out of it. The place holds a full disc while something is live, a ring when nothing is, a
/// disc with a bar in Privacy Mode, and nothing without Discord.
///
/// macOS uses only the opacity.
pub fn icon(state: TrayState) -> (Vec<u8>, u32, u32) {
    draw(state, cfg!(not(target_os = "macos")))
}

fn draw(state: TrayState, colour: bool) -> (Vec<u8>, u32, u32) {
    const N: usize = 32;
    /// Samples along each side of a pixel, for smooth edges.
    const S: usize = 4;
    let ink = |x: f32, y: f32| -> Option<Ink> {
        let from = |cx: f32, cy: f32| ((x - cx).powi(2) + (y - cy).powi(2)).sqrt();
        let badge = from(23.0, 23.0);
        if badge >= 10.5 {
            let (nx, ny) = (x.clamp(7.0, 21.0), y.clamp(7.0, 21.0));
            let picture = from(nx, ny) <= 6.0;
            return picture.then_some(if state == TrayState::Offline {
                DIM
            } else {
                PICTURE
            });
        }
        if badge > 8.0 {
            return None;
        }
        match state {
            TrayState::Live if badge < 3.0 && colour => Some(CORE),
            TrayState::Live => Some(LIVE),
            TrayState::Quiet => (badge > 5.0).then_some(PICTURE),
            TrayState::Private => ((y - 23.0).abs() > 1.5 || badge > 6.0).then_some(PICTURE),
            TrayState::Offline => None,
        }
    };
    let mut px = Vec::with_capacity(N * N * 4);
    for i in 0..N * N {
        let (mut sum, mut hits) = ([0.0; 3], 0.0);
        for s in 0..S * S {
            let at = |pixel: usize, part: usize| pixel as f32 + (part as f32 + 0.5) / S as f32;
            if let Some(c) = ink(at(i % N, s % S), at(i / N, s / S)) {
                hits += 1.0;
                for (all, one) in sum.iter_mut().zip(c) {
                    *all += one;
                }
            }
        }
        let share = f32::max(hits, 1.0);
        px.extend(sum.map(|c| (c / share) as u8));
        px.push((hits / (S * S) as f32 * 255.0) as u8);
    }
    (px, N as u32, N as u32)
}

#[cfg(test)]
mod tests {
    use super::*;
    use presence_core::Profile;

    fn ids(items: &[Item]) -> Vec<String> {
        items
            .iter()
            .filter_map(|i| match i {
                Item::Action { id, .. } | Item::Check { id, .. } => Some(id.clone()),
                Item::Group { label, .. } => Some(label.clone()),
                Item::Separator => None,
            })
            .collect()
    }

    #[test]
    fn every_state_has_its_own_shape() {
        let all = [
            TrayState::Live,
            TrayState::Quiet,
            TrayState::Private,
            TrayState::Offline,
        ];
        // As macOS sees them: opacity only.
        let shapes: std::collections::HashSet<Vec<bool>> = all
            .map(|s| draw(s, false).0.chunks(4).map(|p| p[3] > 0).collect())
            .into();
        assert_eq!(shapes.len(), 4);
        if let Some(dir) = std::env::var_os("TRAY_OUT") {
            for (i, s) in all.into_iter().enumerate() {
                std::fs::write(
                    std::path::Path::new(&dir).join(format!("{i}.rgba")),
                    draw(s, true).0,
                )
                .unwrap();
            }
        }
    }

    #[test]
    fn has_every_required_entry() {
        let got = ids(&model(&State::default(), &Library::default()).items);
        for id in [
            "status",
            "connection",
            "pause",
            "privacy",
            "clear",
            "open",
            "settings",
            "check-updates",
            "quit",
        ] {
            assert!(got.iter().any(|g| g == id), "{id}");
        }
    }

    #[test]
    fn a_found_update_is_named() {
        let state = State {
            update: Some(presence_core::api::Update {
                version: "1.2.3".into(),
                ..Default::default()
            }),
            ..Default::default()
        };
        let m = model(&state, &Library::default());
        assert!(m.tooltip.ends_with("Version 1.2.3 is available"));
        let got = ids(&m.items);
        assert!(got.iter().any(|g| g == "updates") && !got.iter().any(|g| g == "check-updates"));
        assert!(format!("{:?}", m.items).contains("Update to 1.2.3"));
    }

    #[test]
    fn large_libraries_keep_a_short_menu_with_favourites_first() {
        let profile = |i: usize| Profile {
            id: i.to_string(),
            name: format!("P{i}"),
            favorite: i == 4000,
            used_ms: i as i64,
            ..Default::default()
        };
        let lib = Library {
            profiles: (0..5000).map(profile).collect(),
            ..Default::default()
        };
        let m = model(&State::default(), &lib);
        assert_eq!(ids(&m.items)[2], "profile:4000");
        assert!(m.items.len() < 25);
    }

    #[test]
    fn privacy_never_names_the_profile() {
        let lib = Library {
            profiles: vec![Profile {
                id: "a".into(),
                name: "Secret".into(),
                ..Default::default()
            }],
            ..Default::default()
        };
        let state = State {
            private: true,
            reason: Reason::Privacy,
            ..Default::default()
        };
        let m = model(&state, &lib);
        assert_eq!(m.state, TrayState::Private);
        assert!(!m.tooltip.contains("Secret"));
    }
}
