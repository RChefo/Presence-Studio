//! Every name that would change if the product were renamed.
//! `scripts/check-names.mjs` verifies that the packaging files agree with these values.

pub const NAME: &str = "Presence Studio";
pub const SLUG: &str = "presence-studio";
/// Reverse-domain identifier of the desktop application.
pub const IDENTIFIER: &str = "io.github.rchefo.presence-studio";
/// Name under which browsers know the native messaging host. Only `a-z`, `0-9`, `_` and `.`.
pub const NATIVE_HOST: &str = "io.github.rchefo.presence_studio";
pub const REPOSITORY: &str = "https://github.com/RChefo/Presence-Studio";
