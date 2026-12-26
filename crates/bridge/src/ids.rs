//! The extensions that may start this program.
//!
//! No store listing exists yet, so the store entries are placeholders in the right format.
//! Replace them after the first upload to each store.

pub const CHROME_WEB_STORE: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
pub const EDGE_ADDONS: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
pub const OPERA_ADDONS: &str = "cccccccccccccccccccccccccccccccc";
/// Chosen by us. `extensions/product.json` holds the same value for the extension.
pub const FIREFOX: &str = "presence-studio@rchefo.github.io";

/// The unpacked Chromium build. Follows from `devKey` in `extensions/product.json`.
pub const DEVELOPMENT: &str = "mgaengbkaaholmbllagcmdjkcbhfdfeg";

/// Origins for Chromium browsers. Edge reads only the first manifest it finds, so every
/// manifest lists every store.
pub fn origins() -> Vec<String> {
    let mut ids = vec![CHROME_WEB_STORE, EDGE_ADDONS, OPERA_ADDONS];
    if cfg!(any(debug_assertions, feature = "dev-extension")) {
        ids.push(DEVELOPMENT);
    }
    ids.iter()
        .map(|id| format!("chrome-extension://{id}/"))
        .collect()
}

/// Whether the arguments a browser starts us with name one of our extensions. Chromium passes
/// the origin; Firefox passes the path of the manifest and the extension ID.
pub fn is_known_caller(args: &[String]) -> bool {
    let origins = origins();
    args.iter().any(|a| origins.contains(a) || a == FIREFOX)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| (*s).to_owned()).collect()
    }

    #[test]
    fn only_our_extensions_are_known() {
        assert!(is_known_caller(&args(&[
            &format!("chrome-extension://{DEVELOPMENT}/"),
            "--parent-window=0"
        ])));
        assert!(is_known_caller(&args(&[
            "/home/me/.mozilla/x.json",
            FIREFOX
        ])));
        assert!(!is_known_caller(&args(&[
            "chrome-extension://pppppppppppppppppppppppppppppppp/"
        ])));
        assert!(!is_known_caller(&args(&[&format!(
            "chrome-extension://{DEVELOPMENT}.evil/"
        )])));
        assert!(!is_known_caller(&[]));
    }

    #[test]
    fn chromium_ids_have_the_right_form() {
        for id in [CHROME_WEB_STORE, EDGE_ADDONS, OPERA_ADDONS, DEVELOPMENT] {
            assert!(
                id.len() == 32 && id.bytes().all(|b| (b'a'..=b'p').contains(&b)),
                "{id}"
            );
        }
    }

    /// The extensions read their names from this file, because they cannot read Rust.
    #[test]
    fn the_extensions_use_the_same_names() {
        use presence_link::product;
        let shared: serde_json::Value =
            serde_json::from_str(include_str!("../../../extensions/product.json")).unwrap();
        assert_eq!(shared["name"], product::NAME);
        assert_eq!(shared["slug"], product::SLUG);
        assert_eq!(shared["nativeHost"], product::NATIVE_HOST);
        assert_eq!(shared["repository"], product::REPOSITORY);
        assert_eq!(shared["firefoxId"], FIREFOX);
    }
}
