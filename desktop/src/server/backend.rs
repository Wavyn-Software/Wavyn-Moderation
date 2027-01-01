//! server-backend (/wavyn-moderation): the history of moderation, shared by the moderators of each channel, and, once,
//! the profile kept there until 0.2.34 (store.rs). The app proves who it is with the token of each account connected,
//! in its header.

use crate::i18n::tr;
use std::time::Duration;

use reqwest::Method;
use serde_json::Value;

use super::{BACKEND, accounts, http, label, platform_of, user_error};

fn header(platform: &str) -> &'static str {
    match platform {
        super::TWITCH => "X-Twitch-Token",
        _ => "X-Kick-Token",
    }
}

/// The token of each account connected that is still valid. The ones that have to be connected again are left out, and so
/// is YouTube: the history is only of Twitch and Kick, and Google asks for its data to go nowhere it isn't needed.
async fn tokens() -> Vec<(&'static str, String)> {
    let mut list = Vec::new();
    for account in accounts::connected() {
        if account.platform == super::YOUTUBE {
            continue;
        }
        match accounts::credentials(account.platform, None).await {
            Ok(credentials) => list.push((account.platform, credentials.access_token)),
            Err(e) => tracing::warn!(
                "[Backend] Sin la cuenta de {}: {e}",
                label(account.platform)
            ),
        }
    }
    list
}

async fn send_once(
    method: &Method,
    path: &str,
    body: Option<&Value>,
    tokens: &[(&'static str, String)],
) -> anyhow::Result<(u16, Value)> {
    let mut request = http()
        .request(
            method.clone(),
            format!("{}/wavyn-moderation{path}", *BACKEND),
        )
        .timeout(Duration::from_secs(20));
    for (platform, token) in tokens {
        request = request.header(header(platform), token);
    }
    if let Some(body) = body {
        request = request.json(body);
    }
    let response = request.send().await.map_err(|e| {
        // Without the internet, or the server restarting: the user is told, and it isn't a failure of the app
        if e.is_connect() || e.is_timeout() {
            tracing::warn!("[Backend] {method} {path}: {e}");
        } else {
            tracing::error!("[Backend] {method} {path}: {e}");
        }
        user_error(
            502,
            tr!("moderation.desktop.backend.couldntConnectToTheWavynServerTry"),
        )
    })?;
    let status = response.status().as_u16();
    let text = response.text().await.unwrap_or_default();
    Ok((status, serde_json::from_str(&text).unwrap_or(Value::Null)))
}

/// A request to the backend. If it rejects the token of a platform (401 invalid_token), that one is renewed and the
/// request is made again once. Its errors come with its message.
pub async fn call(method: Method, path: &str, body: Option<Value>) -> anyhow::Result<Value> {
    let mut tokens = tokens().await;
    if tokens.is_empty() {
        return Err(user_error(
            401,
            tr!("moderation.desktop.backend.connectATwitchKickOrYoutubeAccount"),
        ));
    }
    let (mut status, mut data) = send_once(&method, path, body.as_ref(), &tokens).await?;
    if status == 401
        && data["code"] == "invalid_token"
        && let Some(platform) = data["platform"].as_str().and_then(platform_of)
        && let Some(index) = tokens.iter().position(|(p, _)| *p == platform)
    {
        let stale = tokens[index].1.clone();
        match accounts::credentials(platform, Some(&stale)).await {
            Ok(renewed) => tokens[index].1 = renewed.access_token,
            Err(_) => {
                tokens.remove(index);
            }
        }
        if !tokens.is_empty() {
            (status, data) = send_once(&method, path, body.as_ref(), &tokens).await?;
        }
    }
    if !(200..300).contains(&status) {
        let message = data["error"].as_str().map(String::from).unwrap_or_else(|| {
            tr!(
                "moderation.desktop.backend.theWavynServerAnsweredWithHttp",
                status = status
            )
        });
        return Err(user_error(status, message));
    }
    Ok(data)
}
