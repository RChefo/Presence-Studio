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
        Connection::AppIdRefused => "Discord refused the application ID",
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

type Ink = [u8; 3];
const TILE: Ink = [0x2a, 0x2b, 0x2d];
const PAPER: Ink = [0xf4, 0xf4, 0xf1];
const DIM: Ink = [0x92, 0x94, 0x97];
const LIVE: Ink = [0xff, 0xa2, 0x1a];

/// The mark in four states that differ in shape, not only in colour: two frames, the front one
/// filled while something is live, a bar in its place in Privacy Mode, and none without Discord.
///
/// Drawn on a 16 px grid, so every edge is sharp at 16 and 32 px. The dark tile keeps it readable
/// on light and dark taskbars. macOS uses only the opacity, so there it has no tile.
pub fn icon(state: TrayState) -> (Vec<u8>, u32, u32) {
    let tile = cfg!(not(target_os = "macos"));
    draw(state, tile)
}

fn draw(state: TrayState, tile: bool) -> (Vec<u8>, u32, u32) {
    const N: usize = 32;
    let mut px = vec![[0u8; 4]; N * N];
    // In half pixels of the 16 px grid.
    let mut fill = |x0: usize, y0: usize, x1: usize, y1: usize, ink: Option<Ink>| {
        for row in px.chunks_mut(N).take(y1).skip(y0) {
            row[x0..x1].fill(ink.map_or([0; 4], |[r, g, b]| [r, g, b, 255]));
        }
    };
    let ground = tile.then_some(TILE);
    let frame = |fill: &mut dyn FnMut(usize, usize, usize, usize, Option<Ink>), x, y, size, ink| {
        fill(x, y, x + size, y + size, Some(ink));
        fill(x + 4, y + 4, x + size - 4, y + size - 4, ground);
    };
    if tile {
        fill(0, 0, N, N, Some(TILE));
        for (x, y) in [(0, 0), (N - 2, 0), (0, N - 2), (N - 2, N - 2)] {
            fill(x, y, x + 2, y + 2, None);
        }
    }
    let offline = state == TrayState::Offline;
    if offline {
        frame(&mut fill, 8, 8, 16, DIM);
    } else {
        frame(&mut fill, 4, 4, 18, PAPER);
        // A gap keeps the front part apart from the frame behind it.
        fill(10, 10, 30, 30, ground);
    }
    match state {
        TrayState::Live => fill(12, 12, 28, 28, Some(LIVE)),
        TrayState::Quiet => frame(&mut fill, 12, 12, 16, PAPER),
        TrayState::Private => fill(12, 18, 28, 24, Some(PAPER)),
        TrayState::Offline => {}
    }
    (px.concat(), N as u32, N as u32)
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
