use presence_core::{
    Rendered, StatusDisplay,
    activity::{LOCAL_PICTURE, RenderedImage},
};
use serde_json::{Map, Value, json};

/// The `activity` object for `SET_ACTIVITY`. Empty fields are left out: Discord refuses `null`
/// and empty strings, and one bad field refuses the whole update.
pub fn activity(a: &Rendered, party_id: &str) -> Value {
    let mut out = Map::new();
    let mut put = |key: &str, value: Value| {
        out.insert(key.to_owned(), value);
    };
    put("type", a.kind.code().into());
    if a.display != StatusDisplay::Name {
        put(
            "status_display_type",
            if a.display == StatusDisplay::State {
                1
            } else {
                2
            }
            .into(),
        );
    }
    let texts = [
        ("name", &a.name),
        ("details", &a.details),
        ("details_url", &a.details_url),
        ("state", &a.state),
        ("state_url", &a.state_url),
    ];
    for (key, text) in texts {
        if let Some(t) = text {
            put(key, t.as_str().into());
        }
    }
    if a.start_ms.is_some() || a.end_ms.is_some() {
        let mut t = Map::new();
        a.start_ms
            .into_iter()
            .for_each(|v| drop(t.insert("start".into(), v.into())));
        a.end_ms
            .into_iter()
            .for_each(|v| drop(t.insert("end".into(), v.into())));
        put("timestamps", t.into());
    }
    let mut assets = Map::new();
    let mut image = |size: &str, image: &Option<RenderedImage>| {
        if let Some(i) = image.as_ref().filter(|i| !i.src.starts_with(LOCAL_PICTURE)) {
            assets.insert(format!("{size}_image"), i.src.as_str().into());
            i.text
                .iter()
                .for_each(|t| drop(assets.insert(format!("{size}_text"), t.as_str().into())));
            i.url
                .iter()
                .for_each(|u| drop(assets.insert(format!("{size}_url"), u.as_str().into())));
        }
    };
    image("large", &a.large);
    image("small", &a.small);
    if !assets.is_empty() {
        put("assets", assets.into());
    }
    if let Some(p) = a.party {
        put("party", json!({ "id": party_id, "size": [p.size, p.max] }));
    }
    if !a.buttons.is_empty() {
        put(
            "buttons",
            a.buttons
                .iter()
                .map(|b| json!({ "label": b.label, "url": b.url }))
                .collect(),
        );
    }
    Value::Object(out)
}

/// Images that were sent and are missing from Discord's reply. This is how an unknown asset key
/// shows up: the command succeeds and the image is silently absent.
pub fn dropped_images(sent: &Value, reply: &Value) -> Vec<&'static str> {
    let has = |v: &Value, key: &str| v["assets"][key].as_str().is_some_and(|s| !s.is_empty());
    ["large_image", "small_image"]
        .into_iter()
        .filter(|k| has(sent, k) && !has(reply, k))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use presence_core::{ActivityKind, Button, Party};

    #[test]
    fn empty_fields_are_left_out() {
        assert_eq!(activity(&Rendered::default(), "p"), json!({ "type": 0 }));
    }

    #[test]
    fn a_picture_that_is_only_on_this_computer_is_not_sent() {
        let image = |src: &str| {
            Some(RenderedImage {
                src: src.into(),
                text: Some("Mine".into()),
                url: None,
            })
        };
        let a = Rendered {
            large: image("https://e.com/a.png"),
            small: image("local:0a1b"),
            ..Default::default()
        };
        assert_eq!(
            activity(&a, "p"),
            json!({ "type": 0, "assets": { "large_image": "https://e.com/a.png", "large_text": "Mine" } })
        );
    }

    #[test]
    fn full_activity_matches_the_documented_shape() {
        let a = Rendered {
            kind: ActivityKind::Listening,
            name: Some("Studio".into()),
            details: Some("Track".into()),
            details_url: Some("https://e.com".into()),
            state: Some("Artist".into()),
            display: StatusDisplay::Details,
            large: Some(RenderedImage {
                src: "cover".into(),
                text: Some("Album".into()),
                url: None,
            }),
            buttons: vec![Button {
                label: "Open".into(),
                url: "https://e.com".into(),
            }],
            start_ms: Some(1),
            end_ms: Some(2),
            party: Some(Party { size: 1, max: 4 }),
            ..Default::default()
        };
        assert_eq!(
            activity(&a, "p"),
            json!({
                "type": 2, "status_display_type": 2, "name": "Studio", "details": "Track",
                "details_url": "https://e.com", "state": "Artist", "timestamps": { "start": 1, "end": 2 },
                "assets": { "large_image": "cover", "large_text": "Album" },
                "party": { "id": "p", "size": [1, 4] },
                "buttons": [{ "label": "Open", "url": "https://e.com" }]
            })
        );
    }

    #[test]
    fn silently_dropped_images_are_noticed() {
        let sent = json!({ "assets": { "large_image": "typo", "small_image": "ok" } });
        assert_eq!(
            dropped_images(&sent, &json!({ "assets": { "small_image": "123" } })),
            ["large_image"]
        );
        assert_eq!(
            dropped_images(&sent, &json!({})),
            ["large_image", "small_image"]
        );
    }
}
