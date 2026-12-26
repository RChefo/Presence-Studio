use crate::vars::Source;
use serde::{Deserialize, Serialize};

/// What an application is allowed to reveal while it is in front.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase", default)]
pub struct AppPrivacy {
    /// `{application}` stays empty.
    pub hide_name: bool,
    /// Editor, browser and media variables stay empty.
    pub hide_details: bool,
}

/// An application the user has linked, ignored or restricted.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase", default)]
pub struct AppRef {
    /// Catalogue identifier, or `custom:<key>` for applications added by hand.
    pub id: String,
    pub name: String,
    /// Platform keys: executable name on Windows, bundle identifier on macOS, window class or
    /// application id on Linux. Empty for catalogue applications.
    pub keys: Vec<String>,
    pub profile: Option<String>,
    /// Switching to this application counts as not switching at all.
    pub ignored: bool,
    pub privacy: AppPrivacy,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KnownApp {
    pub id: &'static str,
    pub name: &'static str,
    /// Starter profile offered when the user links it.
    pub starter: &'static str,
    #[serde(skip)]
    windows: &'static str,
    #[serde(skip)]
    macos: &'static str,
    #[serde(skip)]
    linux: &'static str,
}

macro_rules! catalogue {
    ($($id:literal $name:literal $starter:literal [$win:literal] [$mac:literal] [$linux:literal])*) => {
        /// Keys are lower case and separated by spaces, except on Windows where they are
        /// separated by `/` because executable names may contain spaces.
        pub const CATALOGUE: &[KnownApp] = &[$(KnownApp {
            id: $id, name: $name, starter: $starter, windows: $win, macos: $mac, linux: $linux,
        },)*];
    };
}

catalogue! {
    "chefo" "Chefo IDE" "coding" ["chefo.exe"] ["com.rchefo.chefo"] ["chefo"]
    "vscode" "Visual Studio Code" "coding" ["code.exe/code - insiders.exe"] ["com.microsoft.vscode com.microsoft.vscodeinsiders"] ["code code-insiders code-url-handler com.visualstudio.code"]
    "vscodium" "VSCodium" "coding" ["vscodium.exe"] ["com.vscodium"] ["vscodium codium com.vscodium.codium"]
    "cursor" "Cursor" "coding" ["cursor.exe"] ["com.todesktop.230313mzl4w4u92"] ["cursor"]
    "visualstudio" "Visual Studio" "coding" ["devenv.exe"] [""] [""]
    "zed" "Zed" "coding" ["zed.exe"] ["dev.zed.zed"] ["dev.zed.zed zed"]
    "sublime" "Sublime Text" "coding" ["sublime_text.exe"] ["com.sublimetext.4"] ["sublime_text"]
    "intellij" "IntelliJ IDEA" "coding" ["idea64.exe"] ["com.jetbrains.intellij com.jetbrains.intellij.ce"] ["jetbrains-idea jetbrains-idea-ce"]
    "webstorm" "WebStorm" "coding" ["webstorm64.exe"] ["com.jetbrains.webstorm"] ["jetbrains-webstorm"]
    "pycharm" "PyCharm" "coding" ["pycharm64.exe"] ["com.jetbrains.pycharm com.jetbrains.pycharm.ce"] ["jetbrains-pycharm jetbrains-pycharm-ce"]
    "rider" "Rider" "coding" ["rider64.exe"] ["com.jetbrains.rider"] ["jetbrains-rider"]
    "clion" "CLion" "coding" ["clion64.exe"] ["com.jetbrains.clion"] ["jetbrains-clion"]
    "goland" "GoLand" "coding" ["goland64.exe"] ["com.jetbrains.goland"] ["jetbrains-goland"]
    "phpstorm" "PhpStorm" "coding" ["phpstorm64.exe"] ["com.jetbrains.phpstorm"] ["jetbrains-phpstorm"]
    "rustrover" "RustRover" "coding" ["rustrover64.exe"] ["com.jetbrains.rustrover"] ["jetbrains-rustrover"]
    "androidstudio" "Android Studio" "coding" ["studio64.exe"] ["com.google.android.studio"] ["jetbrains-studio"]
    "xcode" "Xcode" "coding" [""] ["com.apple.dt.xcode"] [""]
    "figma" "Figma" "designing" ["figma.exe"] ["com.figma.desktop"] ["figma-linux"]
    "photoshop" "Photoshop" "designing" ["photoshop.exe"] ["com.adobe.photoshop"] [""]
    "illustrator" "Illustrator" "designing" ["illustrator.exe"] ["com.adobe.illustrator"] [""]
    "affinity" "Affinity" "designing" ["affinity.exe/designer.exe/photo.exe"] ["com.seriflabs.affinitydesigner2 com.seriflabs.affinityphoto2"] [""]
    "blender" "Blender" "designing" ["blender.exe"] ["org.blenderfoundation.blender"] ["blender org.blender.blender"]
    "krita" "Krita" "designing" ["krita.exe"] ["org.kde.krita"] ["krita org.kde.krita"]
    "gimp" "GIMP" "designing" ["gimp.exe/gimp-3.exe/gimp-2.10.exe"] ["org.gimp.gimp"] ["gimp gimp-2.10 gimp-3.0 org.gimp.gimp"]
    "inkscape" "Inkscape" "designing" ["inkscape.exe"] ["org.inkscape.inkscape"] ["inkscape org.inkscape.inkscape"]
    "premiere" "Premiere Pro" "designing" ["adobe premiere pro.exe"] ["com.adobe.premierepro"] [""]
    "aftereffects" "After Effects" "designing" ["afterfx.exe"] ["com.adobe.aftereffects"] [""]
    "resolve" "DaVinci Resolve" "designing" ["resolve.exe"] ["com.blackmagic-design.davinciresolve"] ["resolve"]
    "word" "Microsoft Word" "working" ["winword.exe"] ["com.microsoft.word"] [""]
    "excel" "Microsoft Excel" "working" ["excel.exe"] ["com.microsoft.excel"] [""]
    "powerpoint" "PowerPoint" "working" ["powerpnt.exe"] ["com.microsoft.powerpoint"] [""]
    "libreoffice" "LibreOffice" "working" ["soffice.bin"] ["org.libreoffice.script"] ["libreoffice-writer libreoffice-calc libreoffice-impress libreoffice-draw libreoffice-startcenter"]
    "notion" "Notion" "working" ["notion.exe"] ["notion.id"] ["notion"]
    "obsidian" "Obsidian" "studying" ["obsidian.exe"] ["md.obsidian"] ["obsidian md.obsidian.obsidian"]
    "anki" "Anki" "studying" ["anki.exe"] ["net.ankiweb.dtop"] ["anki net.ankiweb.anki"]
    "acrobat" "Adobe Acrobat" "reading" ["acrobat.exe/acrord32.exe"] ["com.adobe.acrobat.pro com.adobe.reader"] [""]
    "calibre" "calibre" "reading" ["calibre.exe/ebook-viewer.exe"] ["net.kovidgoyal.calibre"] ["calibre-gui calibre-ebook-viewer"]
    "obs" "OBS Studio" "streaming" ["obs64.exe"] ["com.obsproject.obs-studio"] ["obs com.obsproject.studio"]
    "streamlabs" "Streamlabs" "streaming" ["streamlabs obs.exe/streamlabs desktop.exe"] ["com.streamlabs.slobs"] [""]
    "spotify" "Spotify" "music" ["spotify.exe"] ["com.spotify.client"] ["spotify com.spotify.client"]
    "applemusic" "Apple Music" "music" ["applemusic.exe/applemusicwin.exe"] ["com.apple.music"] [""]
    "ableton" "Ableton Live" "music" ["ableton live 12 suite.exe/ableton live 12 standard.exe/ableton live 11 suite.exe"] ["com.ableton.live"] [""]
    "flstudio" "FL Studio" "music" ["fl64.exe"] ["com.image-line.flstudio"] [""]
    "vlc" "VLC" "watching" ["vlc.exe"] ["org.videolan.vlc"] ["vlc org.videolan.vlc"]
    "mpv" "mpv" "watching" ["mpv.exe"] ["io.mpv"] ["mpv io.mpv.mpv"]
    "steam" "Steam" "gaming" ["steam.exe/steamwebhelper.exe"] ["com.valvesoftware.steam"] ["steam steamwebhelper com.valvesoftware.steam"]
    "minecraft" "Minecraft Launcher" "gaming" ["minecraftlauncher.exe"] ["com.mojang.minecraftlauncher"] ["minecraft-launcher"]
    "godot" "Godot" "coding" ["godot.exe"] ["org.godotengine.godot"] ["godot godot_editor godot_projectlist org.godotengine.editor org.godotengine.projectmanager org.godotengine.godot"]
    "unity" "Unity" "coding" ["unity.exe"] ["com.unity3d.unityeditor5.x"] ["unity"]
    "unreal" "Unreal Editor" "coding" ["unrealeditor.exe"] ["com.epicgames.unrealeditor"] ["unrealeditor"]
}

impl KnownApp {
    fn keys(&self) -> impl Iterator<Item = &'static str> {
        let (list, sep) = if cfg!(windows) {
            (self.windows, '/')
        } else if cfg!(target_os = "macos") {
            (self.macos, ' ')
        } else {
            (self.linux, ' ')
        };
        list.split(sep).filter(|k| !k.is_empty())
    }

    /// Whether the application exists on this operating system.
    pub fn available(&self) -> bool {
        self.keys().next().is_some()
    }
}

/// Find the application behind a platform key. The user's own entries win.
pub fn identify<'a>(key: &str, apps: &'a [AppRef]) -> Option<&'a str> {
    let key = key.to_lowercase();
    let custom = apps
        .iter()
        .find(|a| a.keys.iter().any(|k| k.to_lowercase() == key));
    custom.map(|a| a.id.as_str()).or_else(|| {
        CATALOGUE
            .iter()
            .find(|a| a.keys().any(|k| k == key))
            .map(|a| a.id)
    })
}

/// Parts of names that only browsers have. Systems name the same browser in many ways, such as
/// `OperaSoftware.OperaWebBrowser.1739`, so any part counts.
const BROWSERS: [&str; 33] = [
    "brave",
    "chrome",
    "chromium",
    "msedge",
    "microsoftedge",
    "microsoft edge",
    "firefox",
    "opera",
    "safari",
    "vivaldi",
    "duckduckgo",
    "floorp",
    "iexplore",
    "librewolf",
    "mullvad",
    "palemoon",
    "pale moon",
    "seamonkey",
    "thorium",
    "waterfox",
    "whale",
    "yandex",
    "basilisk",
    "catsxp",
    "chatgpt atlas",
    "coccoc",
    "cromite",
    "falkon",
    "icecat",
    "konqueror",
    "maxthon",
    // Everything else that says what it is, such as `torbrowser` or `plasma-browser-integration`.
    "browser",
    "webkit",
];
/// Names too short to look for inside others.
const SHORT_BROWSERS: [&str; 9] = [
    "arc", "comet", "dia", "edge", "epiphany", "helium", "orion", "tor", "zen",
];
/// Browsers built on Firefox. Pages and extensions cannot tell them from it.
const FIREFOXES: [&str; 11] = [
    "firefox",
    "basilisk",
    "floorp",
    "icecat",
    "librewolf",
    "mullvad",
    "palemoon",
    "seamonkey",
    "tor",
    "waterfox",
    "zen",
];
const WEBKITS: [&str; 5] = ["safari", "webkit", "epiphany", "falkon", "orion"];
/// Browsers built on Chromium that do say who they are.
const HONEST: [&str; 3] = ["brave", "edge", "opera"];

/// Whether a media player, as the system names it, is a browser or a site installed from one.
pub fn is_browser(player: &str) -> bool {
    browser(player).is_some()
}

fn browser(name: &str) -> Option<&'static str> {
    let name = name.to_lowercase();
    // Windows knows programs of Mozilla by a number that depends on the folder they are in.
    let number = name.split(';').next().unwrap_or_default();
    if number.len() == 16 && number.chars().all(|c| c.is_ascii_hexdigit()) {
        return Some("firefox");
    }
    let part = |n: &&&str| name.split(|c: char| !c.is_alphanumeric()).any(|p| p == **n);
    let found = BROWSERS.iter().find(|n| name.contains(**n));
    let found = found
        .or_else(|| SHORT_BROWSERS.iter().find(part))
        .copied()?;
    Some(match found {
        "msedge" | "microsoftedge" | "microsoft edge" => "edge",
        "pale moon" => "palemoon",
        other => other,
    })
}

/// Letters and digits only, because systems, catalogues and programs write names differently.
fn squeeze(name: &str) -> String {
    let name = name.trim().to_lowercase();
    let name = name.strip_suffix(".exe").unwrap_or(&name);
    name.chars().filter(|c| c.is_alphanumeric()).collect()
}

/// What a platform key says about the name: `trae.exe` and `com.example.trae` are `trae`.
fn squeeze_key(key: &str) -> String {
    let key = key.trim().to_lowercase();
    match key.strip_suffix(".exe") {
        Some(name) => squeeze(name),
        None => squeeze(key.rsplit('.').next().unwrap_or(&key)),
    }
}

/// Whether an editor or browser that reports under `source` is this application. One that does not
/// say exactly which one it is counts as any of its kind, because hiding too much is better than
/// hiding too little.
pub fn is_same(kind: Source, source: &str, app: &AppRef) -> bool {
    let known = CATALOGUE.iter().find(|a| a.id == app.id);
    let source = source.trim().to_lowercase();
    // `Visual Studio Code - Insiders` belongs to `Visual Studio Code`.
    let is_named = |name: &str| {
        let name = name.trim().to_lowercase();
        !name.is_empty()
            && source
                .strip_prefix(&name)
                .is_some_and(|rest| !rest.starts_with(char::is_alphanumeric))
    };
    // ... and neither belongs to `Visual Studio`, so the longest name counts.
    let owner = CATALOGUE
        .iter()
        .filter(|a| is_named(a.name))
        .max_by_key(|a| a.name.len());
    if let Some(owner) = owner {
        let same_key = |k: &String| owner.keys().any(|o| k.eq_ignore_ascii_case(o));
        if owner.id == app.id || app.keys.iter().any(same_key) {
            return true;
        }
    }
    let short = squeeze(&source);
    let by_key = || app.keys.iter().any(|k| squeeze_key(k) == short);
    if owner.is_none() && (is_named(&app.name) || (!short.is_empty() && by_key())) {
        return true;
    }
    match kind {
        Source::Editor => owner.is_none() && known.is_some_and(|a| a.starter == "coding"),
        Source::Browser => {
            let kind = app.keys.iter().find_map(|k| browser(k));
            let Some(kind) = kind.or_else(|| browser(&app.name)) else {
                return false;
            };
            let (firefox, webkit) = (FIREFOXES.contains(&kind), WEBKITS.contains(&kind));
            match browser(&source) {
                None | Some("browser") => true,
                _ if kind == "browser" => true,
                // Browsers built on Chromium or Firefox often use its name.
                Some("chromium") => !firefox && !webkit,
                Some("chrome") => !firefox && !webkit && !HONEST.contains(&kind),
                Some("firefox") => firefox,
                Some("safari") => webkit,
                Some(s) => s == kind,
            }
        }
        _ => false,
    }
}

/// Whether the system's media controls mean this application. They do not always use the name of
/// its program: `applemusicwin` is `applemusic.exe`.
pub fn is_player(player: &str, app: &AppRef) -> bool {
    if is_browser(player) && is_same(Source::Browser, player, app) {
        return true;
    }
    let known = CATALOGUE.iter().find(|a| a.id == app.id);
    let own = app.keys.iter().map(|k| squeeze_key(k));
    let keys = own.chain(known.into_iter().flat_map(|a| a.keys().map(squeeze_key)));
    let names = known.map(|a| squeeze(a.name)).into_iter();
    let names = names.chain([squeeze(&app.name)]);
    let player = squeeze_key(player);
    keys.chain(names)
        .any(|n| n == player || (n.len() >= 5 && player.contains(&n)))
}

/// Platform keys of an application, for watching whether it is open.
pub fn keys_of(id: &str, apps: &[AppRef]) -> Vec<String> {
    let custom = apps
        .iter()
        .find(|a| a.id == id)
        .map(|a| a.keys.iter().map(|k| k.to_lowercase()).collect::<Vec<_>>());
    match custom {
        Some(keys) if !keys.is_empty() => keys,
        _ => CATALOGUE
            .iter()
            .find(|a| a.id == id)
            .map(|a| a.keys().map(str::to_owned).collect())
            .unwrap_or_default(),
    }
}

pub fn name_of<'a>(id: &str, apps: &'a [AppRef]) -> Option<&'a str> {
    let own = apps
        .iter()
        .find(|a| a.id == id && !a.name.is_empty())
        .map(|a| a.name.as_str());
    own.or_else(|| CATALOGUE.iter().find(|a| a.id == id).map(|a| a.name))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_source_is_matched_with_its_application() {
        let app = |id: &str, name: &str, key: &str| AppRef {
            id: id.into(),
            name: name.into(),
            keys: vec![key.into()]
                .into_iter()
                .filter(|k: &String| !k.is_empty())
                .collect(),
            ..Default::default()
        };
        let code = app("vscode", "", "");
        assert!(
            is_same(Source::Editor, "VS Code", &code)
                && !is_same(Source::Editor, "Cursor", &code)
                && !is_same(Source::Editor, "VS Code", &app("spotify", "", ""))
        );
        let studio = app("visualstudio", "", "");
        assert!(
            is_same(Source::Editor, "Visual Studio", &studio)
                && !is_same(Source::Editor, "Visual Studio Code", &studio)
        );
        assert!(is_same(
            Source::Editor,
            "Trae",
            &app("custom:trae.exe", "", "trae.exe")
        ));
        assert!(is_same(Source::Editor, "Visual Studio Code", &code));
        assert!(is_same(
            Source::Editor,
            "Visual Studio Code - Insiders",
            &code
        ));
        assert!(
            !is_same(Source::Editor, "VSCodium", &code)
                && !is_same(Source::Editor, "Visual Studio Codex", &code)
        );
        let edge = app("custom:msedge.exe", "msedge", "msedge.exe");
        assert!(is_same(Source::Browser, "Microsoft Edge", &edge));
        assert!(
            !is_same(Source::Browser, "Firefox", &edge)
                && !is_same(Source::Editor, "Visual Studio Code", &edge)
        );
        assert!(
            is_same(Source::Browser, "Chromium", &edge),
            "it does not say which one it is"
        );
        let chrome = app("custom:chrome.exe", "Google Chrome", "chrome.exe");
        assert!(
            is_same(Source::Browser, "Google Chrome", &chrome)
                && !is_same(Source::Browser, "Microsoft Edge", &chrome)
        );
    }

    #[test]
    fn browsers_that_use_another_name_are_hidden_too() {
        let hidden = |key: &str, source: &str| {
            let app = AppRef {
                id: format!("custom:{key}"),
                keys: vec![key.into()],
                ..Default::default()
            };
            is_same(Source::Browser, source, &app)
        };
        for key in ["zen.exe", "librewolf.exe", "org.mozilla.firefox"] {
            assert!(
                hidden(key, "Firefox") && !hidden(key, "Google Chrome"),
                "{key}"
            );
        }
        for key in ["comet.exe", "vivaldi.exe", "chrome.exe"] {
            assert!(
                hidden(key, "Google Chrome") && !hidden(key, "Firefox"),
                "{key}"
            );
        }
        assert!(!hidden("msedge.exe", "Google Chrome") && !hidden("brave.exe", "Google Chrome"));
        assert!(!hidden("chrome.exe", "Microsoft Edge") && hidden("chrome.exe", "Chromium"));
    }

    #[test]
    fn players_are_found_under_the_names_windows_uses() {
        let app = |id: &str, key: &str| AppRef {
            id: id.into(),
            keys: vec![key.into()],
            ..Default::default()
        };
        assert!(is_player("applemusicwin.exe", &app("applemusic", "")));
        assert!(is_player("spotify.exe", &app("spotify", "")));
        assert!(!is_player("vlc.exe", &app("spotify", "")));
        assert!(is_player("firefox.exe", &app("custom:zen.exe", "zen.exe")));
        assert!(!is_player("vlc.exe", &app("custom:x", "")));
    }

    #[test]
    fn browsers_are_told_from_players() {
        for browser in [
            "chrome.exe",
            "Chrome._crx_cinhimbnkkaeohfgghhklpk",
            "MSEdge",
            "308046B0AF4A39CB",
            "6F193CCC56814779",
            "308046B0AF4A39CB;PrivateBrowsingAUMID",
            "firefox.instance_1_42",
            "org.mpris.MediaPlayer2.chromium.instance7",
            "plasma-browser-integration",
            "com.brave.Browser",
            "OperaSoftware.OperaWebBrowser.1739281",
            "OperaStable",
            "Yandex.ABCDEF",
            "DuckDuckGo.DesktopBrowser",
            "NAVER.Whale",
            "TorBrowser",
            "arc.exe",
        ] {
            assert!(is_browser(browser), "{browser}");
        }
        for player in [
            "Spotify.exe",
            "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify",
            "vlc",
            "foobar2000.exe",
            "AIMP",
            "Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic",
            "searcher.exe",
        ] {
            assert!(!is_browser(player), "{player}");
        }
    }

    #[test]
    fn catalogue_is_consistent() {
        let mut ids: Vec<_> = CATALOGUE.iter().map(|a| a.id).collect();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), CATALOGUE.len());
        for list in [
            |a: &KnownApp| a.windows,
            |a: &KnownApp| a.macos,
            |a: &KnownApp| a.linux,
        ] {
            for app in CATALOGUE {
                assert_eq!(list(app), list(app).to_lowercase(), "{}", app.id);
            }
        }
    }

    #[test]
    fn own_entries_win_over_the_catalogue() {
        let own = AppRef {
            id: "custom:x".into(),
            keys: vec![
                "Blender.EXE".into(),
                "org.blenderfoundation.blender".into(),
                "blender".into(),
            ],
            ..Default::default()
        };
        let key = if cfg!(windows) {
            "BLENDER.exe"
        } else if cfg!(target_os = "macos") {
            "org.blenderfoundation.blender"
        } else {
            "blender"
        };
        assert_eq!(identify(key, &[]), Some("blender"));
        assert_eq!(identify(key, &[own]), Some("custom:x"));
        assert_eq!(identify("unknown", &[]), None);
    }

    #[test]
    fn a_linked_catalogue_app_keeps_its_keys_and_name() {
        let linked = [AppRef {
            id: "blender".into(),
            profile: Some("p".into()),
            ..Default::default()
        }];
        assert!(!keys_of("blender", &linked).is_empty());
        assert_eq!(name_of("blender", &linked), Some("Blender"));
    }
}
