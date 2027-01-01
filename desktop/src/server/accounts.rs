//! The accounts connected in the app, one per platform: their tokens (in the settings, never sent to the page),
//! renewed through the backend when they expire, and who they are (name and picture).

use crate::i18n::tr;
use std::collections::HashMap;
use std::sync::LazyLock;
use std::time::Duration;

use serde_json::{Value, json};

use super::{BACKEND, PLATFORMS, YOUTUBE, db, http, label, settings, user_error};

/// Renewed when it expires in less than this.
const REFRESH_BEFORE_MS: i64 = 60_000;

fn key(platform: &str, field: &str) -> String {
    format!("account.{platform}.{field}")
}

fn get(platform: &str, field: &str) -> Option<String> {
    settings::get_non_empty(&key(platform, field))
}

/// An account connected in the app.
#[derive(Clone, Debug)]
pub struct Account {
    pub platform: &'static str,
    pub id: String,
    pub username: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
}

pub struct Tokens {
    pub access_token: String,
    pub refresh_token: String,
    /// Milliseconds.
    pub expires_at: i64,
    /// Twitch and Kick: the one of the application of the backend (Twitch asks for it with each request).
    pub client_id: Option<String>,
}

pub struct Credentials {
    pub access_token: String,
    pub client_id: String,
    /// The id of the account on the platform.
    pub account_id: String,
}

pub fn account(platform: &'static str) -> Option<Account> {
    let id = get(platform, "id")?;
    Some(Account {
        platform,
        username: get(platform, "username").unwrap_or_else(|| id.clone()),
        display_name: get(platform, "display_name").unwrap_or_else(|| id.clone()),
        avatar_url: get(platform, "avatar_url"),
        id,
    })
}

/// The accounts connected, in the order of the platforms.
pub fn connected() -> Vec<Account> {
    PLATFORMS.into_iter().filter_map(account).collect()
}

/// The platform revoked the access (or it was never complete): the account has to be connected again.
pub fn needs_reconnect(platform: &str) -> bool {
    get(platform, "refresh_token").is_none()
}

pub fn save(account: &Account, tokens: &Tokens) {
    let platform = account.platform;
    let fields = [
        ("id", Some(account.id.as_str())),
        ("username", Some(account.username.as_str())),
        ("display_name", Some(account.display_name.as_str())),
        ("avatar_url", account.avatar_url.as_deref()),
        ("client_id", tokens.client_id.as_deref()),
    ];
    for (field, value) in fields {
        match value {
            Some(value) => settings::set_logged(&key(platform, field), value),
            None => settings::remove(&key(platform, field)),
        }
    }
    save_tokens(platform, tokens);
}

fn save_tokens(platform: &str, tokens: &Tokens) {
    settings::set_logged(&key(platform, "access_token"), &tokens.access_token);
    settings::set_logged(&key(platform, "refresh_token"), &tokens.refresh_token);
    settings::set_logged(&key(platform, "expires_at"), &tokens.expires_at.to_string());
}

/// Disconnects the account because the user asks for it: on YouTube, the permission is also given back to Google.
pub fn disconnect(platform: &str) {
    if platform == YOUTUBE
        && let Some(token) = get(platform, "refresh_token")
    {
        tokio::spawn(async move { crate::login::revoke_google(http(), &token).await });
    }
    remove(platform);
}

/// Removes the account of the app.
fn remove(platform: &str) {
    for field in [
        "id",
        "username",
        "display_name",
        "avatar_url",
        "client_id",
        "access_token",
        "refresh_token",
        "expires_at",
    ] {
        settings::remove(&key(platform, field));
    }
}

fn reconnect_error(platform: &str) -> anyhow::Error {
    user_error(
        409,
        tr!(
            "moderation.desktop.accounts.theConnectionWithHasExpiredReconnectThe",
            platform = label(platform)
        ),
    )
}

/// One renewal at a time for each platform: Twitch and Kick invalidate the old refresh token when it is used.
static LOCKS: LazyLock<HashMap<&'static str, tokio::sync::Mutex<()>>> = LazyLock::new(|| {
    PLATFORMS
        .into_iter()
        .map(|platform| (platform, tokio::sync::Mutex::new(())))
        .collect()
});

enum RefreshError {
    /// The platform rejected the refresh token.
    Invalid,
    Failed(anyhow::Error),
}

/// Renews the tokens with the backend (POST /<platform>-oauth/refresh, the same Wavyn - APP uses).
async fn refresh(platform: &str, refresh_token: &str) -> Result<Tokens, RefreshError> {
    let response = http()
        .post(format!("{}/{platform}-oauth/refresh", *BACKEND))
        .json(&json!({ "refreshToken": refresh_token }))
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|e| RefreshError::Failed(e.into()))?;
    let status = response.status();
    // 401: the platform rejected the refresh token. The rest (the backend or the platform down) is tried again later.
    if status.as_u16() == 401 {
        return Err(RefreshError::Invalid);
    }
    if !status.is_success() {
        let details: String = response
            .text()
            .await
            .unwrap_or_default()
            .chars()
            .take(300)
            .collect();
        return Err(RefreshError::Failed(anyhow::anyhow!(
            "{} no ha renovado el token (HTTP {status}): {details}",
            label(platform)
        )));
    }
    let data: Value = response
        .json()
        .await
        .map_err(|e| RefreshError::Failed(e.into()))?;
    let access_token = data["accessToken"].as_str().unwrap_or_default().to_string();
    if access_token.is_empty() {
        return Err(RefreshError::Failed(anyhow::anyhow!(tr!(
            "moderation.desktop.accounts.theBackendDidntReturnTheToken",
            platform = label(platform)
        ))));
    }
    Ok(Tokens {
        access_token,
        refresh_token: data["refreshToken"]
            .as_str()
            .unwrap_or(refresh_token)
            .to_string(),
        expires_at: data["expiresAt"].as_f64().unwrap_or(0.0) as i64,
        client_id: None,
    })
}

/// A valid token of the account, renewed if needed. `stale`: the platform has just rejected that token, so it is renewed
/// even if it hasn't expired.
pub async fn credentials(
    platform: &'static str,
    stale: Option<&str>,
) -> anyhow::Result<Credentials> {
    let Some(account) = account(platform) else {
        return Err(user_error(
            409,
            tr!(
                "moderation.desktop.accounts.connectYourAccountFromYourProfile",
                platform = label(platform)
            ),
        ));
    };
    let _guard = LOCKS[platform].lock().await;
    let (Some(access_token), Some(refresh_token)) = (
        get(platform, "access_token"),
        get(platform, "refresh_token"),
    ) else {
        return Err(reconnect_error(platform));
    };
    let client_id = get(platform, "client_id").unwrap_or_default();
    let expires_at = get(platform, "expires_at")
        .and_then(|value| value.parse::<i64>().ok())
        .unwrap_or(0);
    if stale != Some(access_token.as_str()) && expires_at > db::now_ms() + REFRESH_BEFORE_MS {
        return Ok(Credentials {
            access_token,
            client_id,
            account_id: account.id,
        });
    }
    match refresh(platform, &refresh_token).await {
        Ok(tokens) => {
            save_tokens(platform, &tokens);
            Ok(Credentials {
                access_token: tokens.access_token,
                client_id,
                account_id: account.id,
            })
        }
        Err(RefreshError::Invalid) => {
            tracing::warn!(
                "[Cuentas] {} ha rechazado el refresh token: hay que volver a conectar la cuenta.",
                label(platform)
            );
            settings::remove(&key(platform, "refresh_token"));
            Err(reconnect_error(platform))
        }
        Err(RefreshError::Failed(e)) => {
            tracing::error!("[Cuentas] No se pudo renovar {platform}: {e:#}");
            Err(user_error(
                502,
                tr!(
                    "moderation.desktop.accounts.couldntRenewTheConnectionWithTryAgain",
                    platform = label(platform)
                ),
            ))
        }
    }
}

/// The id of the account of the platform connected (to compare with a channel: is it the own one?).
pub async fn account_id(platform: &'static str) -> anyhow::Result<String> {
    Ok(credentials(platform, None).await?.account_id)
}
