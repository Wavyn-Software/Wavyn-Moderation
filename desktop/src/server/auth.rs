//! Connecting the accounts: the OAuth of the backend (with `origin=wavyn-moderation`) comes back here with the tokens,
//! which stay in the app; the account is linked to the profile of the backend. Same addresses as the web had, so the
//! page doesn't change: /api/auth/:provider/start, the `?provider=&error=` / `&linked=1` of the return, /api/auth/signout
//! and DELETE /api/accounts/:provider.

use std::collections::HashMap;
use std::time::Duration;

use axum::extract::{Path, Query};
use axum::response::{IntoResponse, Redirect, Response};
use reqwest::Method;
use serde_json::Value;

use super::accounts::{self, Account, Tokens};
use super::{BACKEND, KICK, TWITCH, YOUTUBE, backend, http, label, platform_of};

/// The origin of the app in the OAuth of the backend (src/integrations/oauth/apps.ts).
const ORIGIN: &str = "wavyn-moderation";

/// The permissions Kick lets uncheck: without all of them, the account isn't connected.
const KICK_SCOPES: [&str; 8] = [
    "user:read",
    "channel:read",
    "channel:write",
    "channel:rewards:read",
    "channel:rewards:write",
    "moderation:ban",
    "moderation:chat_message:manage",
    "chat:write",
];

/// Goes to the page of the platform (through the backend) to connect the account.
pub async fn start(Path(provider): Path<String>) -> Redirect {
    match platform_of(&provider) {
        Some(platform) => Redirect::to(&format!(
            "{}/{platform}-oauth/authorize?origin={ORIGIN}",
            *BACKEND
        )),
        None => Redirect::to("/"),
    }
}

/// Who the account of the tokens is, or the code of the error for the page.
async fn identify(
    platform: &'static str,
    access_token: &str,
    client_id: &str,
) -> Result<Account, &'static str> {
    let get = |url: String| {
        let mut request = http()
            .get(url)
            .bearer_auth(access_token)
            .timeout(Duration::from_secs(15));
        if !client_id.is_empty() {
            request = request.header("Client-Id", client_id);
        }
        async move {
            let response = request.send().await?;
            let status = response.status();
            if !status.is_success() {
                let details: String = response
                    .text()
                    .await
                    .unwrap_or_default()
                    .chars()
                    .take(300)
                    .collect();
                anyhow::bail!("HTTP {status}: {details}");
            }
            Ok::<Value, anyhow::Error>(response.json().await?)
        }
    };
    let text = |value: &Value| match value {
        Value::String(text) => text.clone(),
        Value::Number(number) => number.to_string(),
        _ => String::new(),
    };
    let non_empty = |value: &Value| value.as_str().filter(|t| !t.is_empty()).map(String::from);

    let found: anyhow::Result<Option<Account>> = async {
        Ok(match platform {
            TWITCH => {
                let data = get("https://api.twitch.tv/helix/users".into()).await?;
                let user = &data["data"][0];
                (!text(&user["id"]).is_empty()).then(|| Account {
                    platform,
                    id: text(&user["id"]),
                    username: text(&user["login"]),
                    display_name: text(&user["display_name"]),
                    avatar_url: non_empty(&user["profile_image_url"]),
                })
            }
            KICK => {
                let (users, channels) = tokio::join!(
                    get("https://api.kick.com/public/v1/users".into()),
                    get("https://api.kick.com/public/v1/channels".into())
                );
                let users = users?;
                let user = &users["data"][0];
                let slug = channels
                    .ok()
                    .and_then(|channels| non_empty(&channels["data"][0]["slug"]));
                (!text(&user["user_id"]).is_empty()).then(|| Account {
                    platform,
                    id: text(&user["user_id"]),
                    username: slug.unwrap_or_else(|| text(&user["name"])),
                    display_name: text(&user["name"]),
                    avatar_url: non_empty(&user["profile_picture"]),
                })
            }
            _ => {
                let data = get(
                    "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true".into(),
                )
                .await?;
                let Some(channel) = data["items"].as_array().and_then(|items| items.first()) else {
                    return Ok(None);
                };
                let snippet = &channel["snippet"];
                Some(Account {
                    platform,
                    id: text(&channel["id"]),
                    username: non_empty(&snippet["customUrl"])
                        .unwrap_or_else(|| text(&snippet["title"])),
                    display_name: text(&snippet["title"]),
                    avatar_url: non_empty(&snippet["thumbnails"]["default"]["url"]),
                })
            }
        })
    }
    .await;

    match found {
        Ok(Some(account)) => Ok(account),
        Ok(None) if platform == YOUTUBE => Err("no_channel"),
        Ok(None) => Err("provider"),
        Err(e) => {
            tracing::error!(
                "[OAuth] No se pudo leer la cuenta de {}: {e:#}",
                label(platform)
            );
            Err("provider")
        }
    }
}

/// The permissions of Kick the token lacks (an error if Kick doesn't answer).
async fn missing_kick_scopes(access_token: &str) -> anyhow::Result<Vec<&'static str>> {
    let response = http()
        .post("https://api.kick.com/public/v1/token/introspect")
        .bearer_auth(access_token)
        .timeout(Duration::from_secs(15))
        .send()
        .await?;
    let data: Value = response.json().await.unwrap_or(Value::Null);
    if data["data"]["active"].as_bool() != Some(true) {
        anyhow::bail!("Kick no reconoce el token de la cuenta.");
    }
    let granted: Vec<&str> = data["data"]["scope"]
        .as_str()
        .unwrap_or_default()
        .split(' ')
        .collect();
    Ok(KICK_SCOPES
        .into_iter()
        .filter(|scope| !granted.contains(scope))
        .collect())
}

/// Where the page goes back: to the profile when linking (there were accounts already), to the start otherwise.
fn return_target(platform: &str, linking: bool, error: Option<&str>) -> String {
    let base = if linking { "/profile" } else { "/" };
    match error {
        Some(code) => format!("{base}?provider={platform}&error={code}"),
        None if linking => format!("{base}?provider={platform}&linked=1"),
        None => format!("{base}?provider={platform}"),
    }
}

/// The end of the login. In its own window (src/components/Layout/LoginWindows.tsx), it tells the main one where to go
/// and closes; opened in the main window, it goes there itself.
fn finish_page(target: &str) -> Response {
    let target = serde_json::to_string(target)
        .unwrap_or_else(|_| "\"/\"".into())
        .replace('<', "\\u003c");
    let page = format!(
        r#"<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="utf-8">
    <title>Wavyn - Moderation</title>
    <style>
        body {{ margin: 0; display: grid; place-items: center; height: 100vh; background: #080d16; color: #a5b0c2;
            font: 14px system-ui, sans-serif; }}
    </style>
</head>
<body>
    <p>Volviendo a Wavyn - Moderation…</p>
    <script>
        const target = {target};
        if (window.opener && !window.opener.closed) {{
            window.opener.postMessage({{ type: "wavyn-login", target }}, location.origin);
            window.close();
        }} else {{
            location.replace(target);
        }}
    </script>
</body>
</html>"#
    );
    super::api::no_store(
        (
            [(axum::http::header::CONTENT_TYPE, "text/html; charset=utf-8")],
            page,
        )
            .into_response(),
    )
}

fn back(platform: &str, linking: bool, error: Option<&str>) -> Response {
    finish_page(&return_target(platform, linking, error))
}

/// The return of the OAuth of the backend: `?client_id&access_token&refresh_token&expiry_date`, or `?error=`.
async fn callback(platform: &'static str, params: HashMap<String, String>) -> Response {
    let linking = !accounts::connected().is_empty();
    let get = |key: &str| {
        params
            .get(key)
            .map(String::as_str)
            .filter(|v| !v.is_empty())
    };

    if let Some(error) = get("error") {
        tracing::warn!("[OAuth] {} ha devuelto un error: {error}", label(platform));
        // The page knows the codes of src/shared/authErrors.ts (and access_denied).
        let code = if error == "access_denied" {
            "cancelled"
        } else {
            "provider"
        };
        return back(platform, linking, Some(code));
    }
    let client_id = get("client_id").unwrap_or_default();
    let (Some(access_token), Some(refresh_token), Some(expires_at)) = (
        get("access_token"),
        get("refresh_token"),
        get("expiry_date").and_then(|value| value.parse::<f64>().ok()),
    ) else {
        tracing::error!("[OAuth] {} ha vuelto sin los tokens.", label(platform));
        return back(platform, linking, Some("provider"));
    };
    if platform != YOUTUBE && client_id.is_empty() {
        tracing::error!("[OAuth] {} ha vuelto sin el client_id.", label(platform));
        return back(platform, linking, Some("provider"));
    }

    if platform == KICK {
        match missing_kick_scopes(access_token).await {
            Ok(missing) if missing.is_empty() => {}
            Ok(missing) => {
                tracing::warn!(
                    "[OAuth] Faltan los permisos de Kick: {}.",
                    missing.join(", ")
                );
                return back(platform, linking, Some("permissions"));
            }
            Err(e) => {
                tracing::error!("[OAuth] No se pudieron comprobar los permisos de Kick: {e:#}");
                return back(platform, linking, Some("provider"));
            }
        }
    }

    let account = match identify(platform, access_token, client_id).await {
        Ok(account) => account,
        Err(code) => return back(platform, linking, Some(code)),
    };
    // Another account of the same platform: it is disconnected first (on the profile too).
    if let Some(current) = accounts::account(platform)
        && current.id != account.id
    {
        return back(platform, linking, Some("already_linked"));
    }

    accounts::save(
        &account,
        &Tokens {
            access_token: access_token.to_string(),
            refresh_token: refresh_token.to_string(),
            expires_at: expires_at as i64,
            client_id: (platform != YOUTUBE).then(|| client_id.to_string()),
        },
    );
    tracing::info!(
        "[OAuth] Cuenta de {} conectada: {}",
        label(platform),
        account.display_name
    );

    // To the profile of the other accounts connected; alone, the backend finds its profile (or creates one) when it is
    // read. If the backend fails, the account stays connected in the app.
    let others = accounts::connected()
        .iter()
        .any(|other| other.platform != platform);
    let linked = if others {
        backend::call(Method::POST, &format!("/profile/accounts/{platform}"), None).await
    } else {
        backend::call(Method::GET, "/profile", None).await
    };
    if let Err(e) = linked {
        let (status, message) = super::error_parts(&e);
        tracing::warn!(
            "[OAuth] No se pudo vincular la cuenta de {platform} al perfil ({status}): {message}"
        );
        if status == 409 {
            accounts::remove(platform);
            return back(platform, linking, Some("already_linked"));
        }
    }
    back(platform, linking, None)
}

pub async fn twitch_callback(Query(params): Query<HashMap<String, String>>) -> Response {
    callback(TWITCH, params).await
}

pub async fn kick_callback(Query(params): Query<HashMap<String, String>>) -> Response {
    callback(KICK, params).await
}

pub async fn youtube_callback(Query(params): Query<HashMap<String, String>>) -> Response {
    callback(YOUTUBE, params).await
}

/// Disconnects every account of the app (the profile of the backend stays, for when they are connected again).
pub async fn sign_out() -> Response {
    for account in accounts::connected() {
        accounts::remove(account.platform);
    }
    tracing::info!("[OAuth] Sesión cerrada: cuentas desconectadas.");
    super::api::json_ok(serde_json::json!({ "success": true }))
}

/// Unlinks an account of the profile and disconnects it from the app. The last one can't be: there would be no way back
/// in.
pub async fn unlink(Path(provider): Path<String>) -> Response {
    super::api::respond(async {
        let Some(platform) = platform_of(&provider) else {
            return Err(super::user_error(404, "Esa plataforma no existe."));
        };
        let profile = backend::call(
            Method::DELETE,
            &format!("/profile/accounts/{platform}"),
            None,
        )
        .await?;
        accounts::remove(platform);
        Ok(backend::with_local_state(profile))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn return_addresses() {
        assert_eq!(return_target("kick", false, None), "/?provider=kick");
        assert_eq!(
            return_target("kick", true, None),
            "/profile?provider=kick&linked=1"
        );
        assert_eq!(
            return_target("twitch", true, Some("cancelled")),
            "/profile?provider=twitch&error=cancelled"
        );
    }

    #[tokio::test]
    async fn the_page_tells_the_main_window() {
        let response = back("kick", true, None);
        assert_eq!(
            response.headers()["content-type"],
            "text/html; charset=utf-8"
        );
        let body = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        let page = String::from_utf8(body.to_vec()).unwrap();
        assert!(page.contains(r#"const target = "/profile?provider=kick&linked=1";"#));
        assert!(page.contains("window.close()"));
    }
}
