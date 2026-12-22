//! What the moderators share, in server-backend (/wavyn-moderation): the profile, the channels, the groups and the
//! history. The app proves who it is with the token of each account connected, in its header.

use std::time::Duration;

use reqwest::Method;
use serde_json::{Value, json};

use super::{BACKEND, accounts, http, label, platform_of, user_error};

fn header(platform: &str) -> &'static str {
    match platform {
        super::TWITCH => "X-Twitch-Token",
        super::KICK => "X-Kick-Token",
        _ => "X-YouTube-Token",
    }
}

/// The token of each account connected that is still valid. The ones that have to be connected again are left out.
async fn tokens() -> Vec<(&'static str, String)> {
    let mut list = Vec::new();
    for account in accounts::connected() {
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
        tracing::error!("[Backend] {method} {path}: {e}");
        user_error(
            502,
            "No se ha podido conectar con el servidor de Wavyn. Inténtalo de nuevo en unos minutos.",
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
            "Conecta una cuenta de Twitch, Kick o YouTube.",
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
        let message = data["error"]
            .as_str()
            .map(String::from)
            .unwrap_or_else(|| format!("El servidor de Wavyn ha respondido con HTTP {status}."));
        return Err(user_error(status, message));
    }
    Ok(data)
}

/// The profile, with `needsReconnect` on the accounts this app doesn't have connected (or must connect again).
pub fn with_local_state(mut profile: Value) -> Value {
    if let Some(list) = profile["accounts"].as_array_mut() {
        for account in list {
            let provider = account["provider"].as_str().and_then(platform_of);
            let connected = provider
                .and_then(accounts::account)
                .is_some_and(|local| Some(local.id.as_str()) == account["id"].as_str());
            let reconnect = !connected || provider.is_none_or(accounts::needs_reconnect);
            account["needsReconnect"] = json!(reconnect);
        }
    }
    profile
}

pub async fn profile() -> anyhow::Result<Value> {
    Ok(with_local_state(call(Method::GET, "/profile", None).await?))
}
