//! The new versions: the latest one, asked to bcknd, and the ones announced in Redis when an installer is uploaded
//! (scripts/dist-new-version.mjs). The download and the installation are done by the server (the /update page): it
//! asks this app to run the installer through the command channel (backend.rs).

use crate::i18n::tr;
use std::sync::Arc;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde_json::Value;

use crate::app::App;

const REDIS_URL: &str = "wss://redis.xtomanuel.dev/?mode=sub&channel=wavyn-moderation:update";
pub const UPDATE_CHANNEL: &str = "wavyn-moderation:update";

fn parse_version(version: &str) -> Option<[u64; 3]> {
    let version = version.trim().trim_start_matches('v');
    let mut parts = version.splitn(3, '.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next()?.parse().ok()?;
    let digits: String = parts
        .next()?
        .chars()
        .take_while(char::is_ascii_digit)
        .collect();
    Some([major, minor, digits.parse().ok()?])
}

/// Whether the remote version (x.y.z) is higher than the local one.
pub fn is_higher_version(remote: &str, local: &str) -> bool {
    match (parse_version(remote), parse_version(local)) {
        (Some(remote), Some(local)) => remote > local,
        _ => false,
    }
}

/// The latest version, if it is higher than this one.
pub async fn available_version(app: &App) -> anyhow::Result<Option<String>> {
    let response = app
        .http
        .get(format!(
            "{}/wavyn-moderation/version",
            *crate::server::BACKEND
        ))
        .send()
        .await?;
    if !response.status().is_success() {
        anyhow::bail!(tr!(
            "desktop.app.bckndAnsweredHttp",
            status = response.status().as_u16()
        ));
    }
    let value: Value = response.json().await?;
    Ok(value
        .get("version")
        .and_then(Value::as_str)
        .filter(|latest| is_higher_version(latest, app.version))
        .map(String::from))
}

/// Listens in Redis for the new versions, reconnecting while the app runs.
pub async fn subscribe(app: Arc<App>) {
    loop {
        match tokio_tungstenite::connect_async(REDIS_URL).await {
            Ok((mut socket, _)) => {
                tracing::info!("Suscrito a {UPDATE_CHANNEL}.");
                while let Some(message) = socket.next().await {
                    match message {
                        Ok(tokio_tungstenite::tungstenite::Message::Text(text)) => {
                            handle_announcement(&app, &text)
                        }
                        Ok(tokio_tungstenite::tungstenite::Message::Ping(data)) => {
                            let _ = socket
                                .send(tokio_tungstenite::tungstenite::Message::Pong(data))
                                .await;
                        }
                        Ok(tokio_tungstenite::tungstenite::Message::Close(_)) | Err(_) => break,
                        _ => {}
                    }
                }
            }
            Err(e) => tracing::warn!("Error en el WebSocket de actualizaciones: {e}"),
        }
        tokio::time::sleep(Duration::from_secs(5)).await;
    }
}

fn handle_announcement(app: &Arc<App>, text: &str) {
    let Ok(payload) = serde_json::from_str::<Value>(text) else {
        return;
    };
    if payload.get("channel").and_then(Value::as_str) != Some(UPDATE_CHANNEL) {
        return;
    }
    // Depending on how it is published, message arrives as serialized JSON or already as an object
    let message = match payload.get("message") {
        Some(Value::String(text)) => serde_json::from_str::<Value>(text).unwrap_or(Value::Null),
        Some(value) => value.clone(),
        None => return,
    };
    if message.get("type").and_then(Value::as_str) != Some("update.available") {
        return;
    }
    let Some(version) = message.get("version").and_then(Value::as_str) else {
        return;
    };
    tracing::info!("Nueva versión anunciada: v{version}");
    if is_higher_version(version, app.version) {
        app.notify_update(version.to_string());
    } else {
        tracing::info!("v{version} no es superior a v{}.", app.version);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions() {
        assert!(is_higher_version("0.55.0", "0.54.3"));
        assert!(is_higher_version("v1.0.0", "0.99.99"));
        assert!(!is_higher_version("0.54.3", "0.54.3"));
        assert!(!is_higher_version("x", "0.54.3"));
    }
}
