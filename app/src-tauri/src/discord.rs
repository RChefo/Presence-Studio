//! The only questions asked to Discord's website, and only after the user pressed a button: the
//! public name of a Discord application and the images uploaded to it. Both work without signing in.
//! Discord does not document the image list, so the interface also works when it is gone.

use serde::{Deserialize, Serialize};
use std::time::Duration;

const API: &str = "https://discord.com/api/v10";
const MAX_BYTES: usize = 2 << 20;

#[derive(Serialize)]
pub struct App {
    name: String,
    assets: Vec<Asset>,
}

#[derive(Serialize, Deserialize)]
struct Asset {
    id: String,
    name: String,
}

#[derive(Deserialize)]
struct Info {
    name: String,
}

fn valid(id: &str) -> bool {
    (17..=20).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit())
}

async fn get<T: serde::de::DeserializeOwned>(
    client: &reqwest::Client,
    url: String,
) -> Result<T, String> {
    let mut answer = client.get(url).send().await.map_err(|_| "no answer")?;
    if !answer.status().is_success() {
        return Err(format!("Discord answered {}", answer.status().as_u16()));
    }
    let mut body = Vec::new();
    while let Some(chunk) = answer.chunk().await.map_err(|_| "no answer")? {
        body.extend_from_slice(&chunk);
        if body.len() > MAX_BYTES {
            return Err("the answer is too long".into());
        }
    }
    serde_json::from_slice(&body).map_err(|_| "unexpected answer".into())
}

/// Without a provider, building a client would end the program. A second call changes nothing.
/// It is the one the updater uses. The other needs a C compiler and adds a second copy.
pub fn use_ring() {
    #[expect(
        deprecated,
        reason = "only warns that it has no post-quantum algorithms"
    )]
    let _ = rustls::crypto::ring::default_provider().install_default();
}

fn client() -> Result<reqwest::Client, String> {
    use_ring();
    reqwest::Client::builder()
        .user_agent(concat!("PresenceStudio/", env!("CARGO_PKG_VERSION")))
        .https_only(true)
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn discord_app(id: String) -> Result<App, String> {
    if !valid(&id) {
        return Err("not an application ID".into());
    }
    let client = client()?;
    let info: Info = get(&client, format!("{API}/applications/{id}/rpc")).await?;
    let assets: Vec<Asset> = get(&client, format!("{API}/oauth2/applications/{id}/assets"))
        .await
        .unwrap_or_default();
    Ok(App {
        name: info.name,
        assets,
    })
}

#[cfg(test)]
mod tests {
    use super::{client, valid};

    #[test]
    fn a_client_can_be_made() {
        assert!(client().is_ok() && client().is_ok());
    }

    #[test]
    fn only_numbers_reach_the_address() {
        assert!(valid("123456789012345678"));
        for id in [
            "",
            "123",
            "12345678901234567/",
            "../../users/@me00",
            "１２３４５６７８９０１２３４５６７",
        ] {
            assert!(!valid(id), "{id}");
        }
    }
}
