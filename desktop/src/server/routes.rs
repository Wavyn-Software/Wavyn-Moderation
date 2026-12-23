//! The routes of the moderation (/api): the same addresses, bodies and answers the web had (src/routes/api), so the page
//! doesn't change. The profile, the channels and the groups are in the app (store.rs); the history, in the server, with a
//! copy in the app; the rest goes to the platforms with the accounts of the app.

use std::collections::HashMap;

use axum::Router;
use axum::body::Bytes;
use axum::extract::{Path, Query, RawQuery};
use axum::response::Response;
use axum::routing::{delete, get, post, put};
use percent_encoding::{NON_ALPHANUMERIC, utf8_percent_encode};
use reqwest::Method;
use serde_json::{Value, json};

use super::api::{body_json, respond};
use super::commands::{self, ChatCommand, CommandTarget};
use super::twitch::StreamChanges;
use super::{
    KICK, TWITCH, YOUTUBE, accounts, auth, backend, kick, label, live, store, twitch, user_error,
    youtube,
};

type Params = Query<HashMap<String, String>>;

const CHANNEL_REQUIRED: &str = "El canal es obligatorio.";
const USER_REQUIRED: &str = "El identificador del usuario es obligatorio.";
const MESSAGE_ID_REQUIRED: &str = "El identificador del mensaje es obligatorio.";
const GROUP_REQUIRED: &str = "El grupo es obligatorio.";

pub fn router<S: Clone + Send + Sync + 'static>() -> Router<S> {
    Router::new()
        .route("/api/auth/{provider}/start", get(auth::start))
        .route("/api/auth/signout", post(auth::sign_out))
        .route("/api/twitch/oauth/callback", get(auth::twitch_callback))
        .route("/api/kick/oauth/callback", get(auth::kick_callback))
        .route("/api/youtube/oauth/callback", get(auth::youtube_callback))
        .route("/api/accounts/{provider}", delete(auth::unlink))
        .route("/api/me", get(me))
        .route("/api/profile/display", put(profile_display))
        .route(
            "/api/channels",
            post(channel_save)
                .put(channel_choose)
                .delete(channel_remove),
        )
        .route(
            "/api/groups",
            post(group_create).put(group_update).delete(group_remove),
        )
        .route("/api/live", get(live_targets))
        .route("/api/moderate/{id}", get(moderation_target))
        .route("/api/viewer", get(viewer))
        .route("/api/moderation", post(moderation))
        .route(
            "/api/moderation/log",
            get(moderation_log).post(moderation_log_add),
        )
        .route("/api/chat/send", post(chat_send))
        .route("/api/chat/command", post(chat_command))
        .route("/api/stream-info", get(stream_info).put(stream_info_update))
        .route("/api/stream-info/categories", get(categories))
        .route("/api/kick/chat", post(kick_chat))
        .route("/api/kick/search", get(kick_search))
        .route(
            "/api/kick/rewards",
            get(kick_rewards)
                .post(kick_reward_create)
                .put(kick_reward_update)
                .delete(kick_reward_delete),
        )
        .route("/api/twitch/badges", get(twitch_badges))
        .route("/api/twitch/channels", get(twitch_channels))
        .route(
            "/api/twitch/chat-modes",
            get(twitch_shield).put(twitch_chat_modes),
        )
        .route("/api/twitch/events", post(twitch_events))
        .route(
            "/api/twitch/pin",
            get(twitch_pinned).put(twitch_pin).delete(twitch_unpin),
        )
        .route(
            "/api/twitch/polls",
            get(twitch_polls)
                .post(twitch_poll_create)
                .put(twitch_poll_update),
        )
        .route(
            "/api/twitch/unban-requests",
            get(twitch_unban_requests).put(twitch_unban_resolve),
        )
        .route(
            "/api/twitch/blocked-terms",
            get(twitch_blocked_terms)
                .post(twitch_blocked_term_add)
                .delete(twitch_blocked_term_remove),
        )
        .route("/api/twitch/users", get(twitch_user))
        .route("/api/youtube/chat", get(youtube_chat))
        .route("/api/youtube/live", get(youtube_live))
}

// ── Reading the requests ─────────────────────────────────────────────────────────────────────────────────────────────

fn success() -> Value {
    json!({ "success": true })
}

/// The JSON body (an empty object if it isn't valid).
fn body(bytes: &Bytes) -> Value {
    match body_json(bytes) {
        Some(value @ Value::Object(_)) => value,
        _ => json!({}),
    }
}

/// A required text field.
fn text(value: Option<&Value>, message: &str, max: usize) -> anyhow::Result<String> {
    let result = value.and_then(Value::as_str).unwrap_or_default().trim();
    if result.is_empty() {
        return Err(user_error(400, message));
    }
    if result.chars().count() > max {
        return Err(user_error(
            400,
            format!("El texto no puede superar los {max} caracteres."),
        ));
    }
    Ok(result.to_string())
}

fn query_text(
    query: &HashMap<String, String>,
    key: &str,
    message: &str,
    max: usize,
) -> anyhow::Result<String> {
    text(
        query.get(key).map(|v| Value::String(v.clone())).as_ref(),
        message,
        max,
    )
}

/// A numeric id (users and channels of Twitch and Kick).
fn numeric_id(value: Option<&Value>, message: &str) -> anyhow::Result<String> {
    let result = match value {
        Some(Value::String(text)) => text.clone(),
        _ => String::new(),
    };
    let valid = (1..=15).contains(&result.len()) && result.chars().all(|c| c.is_ascii_digit());
    if !valid {
        return Err(user_error(400, message));
    }
    Ok(result)
}

fn query_id(query: &HashMap<String, String>, key: &str, message: &str) -> anyhow::Result<String> {
    numeric_id(
        query.get(key).map(|v| Value::String(v.clone())).as_ref(),
        message,
    )
}

/// Twitch or Kick, the platforms whose channels are moderated.
fn moderated_platform(value: Option<&Value>, message: &str) -> anyhow::Result<&'static str> {
    match value.and_then(Value::as_str) {
        Some("twitch") => Ok(TWITCH),
        Some("kick") => Ok(KICK),
        _ => Err(user_error(400, message)),
    }
}

fn any_platform(value: Option<&Value>) -> anyhow::Result<&'static str> {
    value
        .and_then(Value::as_str)
        .and_then(super::platform_of)
        .ok_or_else(|| user_error(400, "Esa plataforma no existe."))
}

// ── Profile, channels and groups (store.rs) ─────────────────────────────────────────────────────────────────────────

async fn me() -> Response {
    respond(store::profile()).await
}

/// Chooses the account whose name and picture the profile shows.
async fn profile_display(bytes: Bytes) -> Response {
    respond(async move { store::set_display(any_platform(body(&bytes).get("platform"))?).await })
        .await
}

/// Chooses the channel moderated on Twitch or Kick; without `id`, the one of the account itself.
async fn channel_choose(bytes: Bytes) -> Response {
    respond(async move {
        let body = body(&bytes);
        let platform = moderated_platform(
            body.get("platform"),
            "En esa plataforma no se pueden elegir canales.",
        )?;
        let id = match body.get("id") {
            Some(Value::String(id)) if !id.is_empty() => {
                Some(numeric_id(Some(&json!(id)), CHANNEL_REQUIRED)?)
            }
            _ => None,
        };
        store::choose_channel(platform, id).await
    })
    .await
}

/// Finds a channel of Kick by its name or address and, if the account moderates it, saves it in the list. The official
/// API doesn't say who moderates: it is asked to the web of Kick from here, the PC of the moderator.
async fn channel_save(bytes: Bytes) -> Response {
    respond(async move {
        let body = body(&bytes);
        let value = text(
            body.get("value"),
            "Escribe el nombre o la dirección del canal.",
            300,
        )?;
        let Some(channel) = kick::find_channel(&value).await? else {
            return Err(user_error(404, "No se ha encontrado ese canal de Kick."));
        };
        if channel["id"] == accounts::account_id(KICK).await?.as_str() {
            return Err(user_error(409, "Tu canal ya está en la lista."));
        }
        if !kick::is_moderator(channel["login"].as_str().unwrap_or_default()).await? {
            return Err(user_error(
                403,
                format!(
                    "No eres moderador de {} en Kick.",
                    channel["name"].as_str().unwrap_or_default()
                ),
            ));
        }
        store::save_channel(&channel).await
    })
    .await
}

/// Removes a channel of Kick from the list; if it was the chosen one, it goes back to the one of the account itself.
async fn channel_remove(bytes: Bytes) -> Response {
    respond(async move {
        let id = text(body(&bytes).get("id"), CHANNEL_REQUIRED, 500)?;
        store::remove_saved_channel(&id).await
    })
    .await
}

/// `{ name, channels: { twitch: id, kick: id } }`.
async fn group_create(bytes: Bytes) -> Response {
    respond(async move { store::add_group(&body(&bytes)).await }).await
}

async fn group_update(bytes: Bytes) -> Response {
    respond(async move {
        let body = body(&bytes);
        let id = text(body.get("id"), GROUP_REQUIRED, 500)?;
        store::update_group(&id, &body).await
    })
    .await
}

async fn group_remove(bytes: Bytes) -> Response {
    respond(async move {
        let id = text(body(&bytes).get("id"), GROUP_REQUIRED, 500)?;
        store::remove_group(&id).await
    })
    .await
}

// ── Lives and moderation ─────────────────────────────────────────────────────────────────────────────────────────────

/// The channels the account moderates and are live.
async fn live_targets() -> Response {
    respond(async {
        let profile = store::profile().await?;
        Ok(live::get_live_targets(&profile).await)
    })
    .await
}

/// What is moderated in /moderate/:id, with the profile (the loader of the page in the web).
async fn moderation_target(Path(id): Path<String>) -> Response {
    respond(async move {
        let profile = store::profile().await?;
        let Some(mut target) = live::get_moderation_target(&profile, &id).await? else {
            return Err(user_error(
                404,
                "No se ha encontrado ese canal o grupo entre los que moderas.",
            ));
        };
        target["profile"] = profile;
        Ok(target)
    })
    .await
}

/// The data of a user of the chat: when they created the account and since when they follow the channel.
async fn viewer(Query(query): Params) -> Response {
    respond(async move {
        let platform = moderated_platform(
            query.get("platform").map(|p| json!(p)).as_ref(),
            "Esa plataforma no da datos de sus usuarios.",
        )?;
        if platform == KICK {
            return kick::get_viewer(
                &query_text(&query, "channel", CHANNEL_REQUIRED, 60)?,
                &query_text(&query, "username", "El usuario es obligatorio.", 60)?,
            )
            .await;
        }
        twitch::get_viewer(
            &query_id(&query, "channelId", CHANNEL_REQUIRED)?,
            &query_id(&query, "userId", "El usuario es obligatorio.")?,
        )
        .await
    })
    .await
}

/// Moderation actions. The channel comes from the page: the action applies in the chat being seen.
async fn moderation(bytes: Bytes) -> Response {
    respond(async move {
        let body = body(&bytes);
        let platform = any_platform(body.get("platform"))?;
        let action = body["action"].as_str().unwrap_or_default();

        if action == "deleteMessage" {
            let message_id = text(body.get("messageId"), MESSAGE_ID_REQUIRED, 500)?;
            match platform {
                KICK => kick::delete_message(&message_id).await?,
                YOUTUBE => youtube::delete_message(&message_id).await?,
                _ => {
                    twitch::delete_message(
                        &numeric_id(body.get("channelId"), CHANNEL_REQUIRED)?,
                        &message_id,
                    )
                    .await?
                }
            }
            return Ok(success());
        }

        if platform == TWITCH && action == "automod" {
            let decision = body["decision"].as_str().unwrap_or_default();
            if decision != "ALLOW" && decision != "DENY" {
                return Err(user_error(400, "La decisión no es válida."));
            }
            twitch::resolve_automod(
                &text(body.get("messageId"), MESSAGE_ID_REQUIRED, 500)?,
                decision,
            )
            .await?;
            return Ok(success());
        }

        let unavailable = || {
            user_error(
                400,
                format!("Esa acción no está disponible en {}.", label(platform)),
            )
        };
        if platform == YOUTUBE {
            return Err(unavailable());
        }

        let channel_id = numeric_id(body.get("channelId"), CHANNEL_REQUIRED)?;
        let user_id = numeric_id(body.get("userId"), USER_REQUIRED)?;

        if platform == TWITCH && action == "warn" {
            let reason = text(
                body.get("reason"),
                "Debes indicar el motivo de la advertencia.",
                500,
            )?;
            twitch::warn_user(&channel_id, &user_id, &reason).await?;
            return Ok(success());
        }

        // Checked here, not with a default value: without a duration, the platform would ban forever.
        if action == "timeout" && !body["duration"].is_number() {
            return Err(user_error(400, "Falta la duración del timeout."));
        }
        if action != "timeout" && action != "ban" {
            return Err(unavailable());
        }
        let duration =
            (action == "timeout").then(|| body["duration"].as_f64().unwrap_or(0.0) as i64);
        let reason = match body.get("reason") {
            Some(Value::String(reason)) if !reason.is_empty() => {
                Some(text(Some(&json!(reason)), "El motivo no es válido.", 500)?)
            }
            Some(Value::Null | Value::Bool(false)) | None => None,
            Some(_) => return Err(user_error(400, "El motivo no es válido.")),
        };
        if platform == KICK {
            kick::ban_user(&channel_id, &user_id, duration, reason.as_deref()).await?;
        } else {
            twitch::ban_user(&channel_id, &user_id, duration, reason.as_deref()).await?;
        }
        Ok(success())
    })
    .await
}

fn encode(text: &str) -> String {
    utf8_percent_encode(text, NON_ALPHANUMERIC).to_string()
}

/// A channel of the history: `twitch:1` or `kick:2`.
fn log_channel(
    platform: Option<&Value>,
    id: Option<&Value>,
) -> anyhow::Result<(&'static str, String)> {
    let platform = moderated_platform(platform, CHANNEL_REQUIRED)?;
    // The id can come as a number.
    let id = id.map(|id| match id {
        Value::Number(number) => json!(number.to_string()),
        other => other.clone(),
    });
    Ok((platform, numeric_id(id.as_ref(), CHANNEL_REQUIRED)?))
}

/// `?channel=twitch:1&channel=kick:2`, with `before`, `category` and `targetId` optional. From the server, kept in the
/// app; without the server, the copy of the app.
async fn moderation_log(RawQuery(query): RawQuery) -> Response {
    respond(async move {
        let address = format!("http://localhost/?{}", query.unwrap_or_default());
        let pairs: Vec<(String, String)> = reqwest::Url::parse(&address)
            .map(|url| url.query_pairs().into_owned().collect())
            .unwrap_or_default();
        let value = |key: &str| {
            pairs
                .iter()
                .find(|(k, _)| k == key)
                .map(|(_, v)| v.as_str())
                .filter(|v| !v.is_empty())
        };
        let channels = pairs
            .iter()
            .filter(|(key, _)| key == "channel")
            .map(|(_, channel)| {
                let (platform, id) = channel.split_once(':').unwrap_or_default();
                let (platform, id) = log_channel(Some(&json!(platform)), Some(&json!(id)))?;
                Ok(format!("{platform}:{id}"))
            })
            .collect::<anyhow::Result<Vec<_>>>()?;
        if channels.is_empty() || channels.len() > 2 {
            return Err(user_error(400, CHANNEL_REQUIRED));
        }
        let before = match value("before") {
            Some(before) => before
                .parse::<f64>()
                .ok()
                .filter(|b| b.is_finite() && b.abs() <= 8.64e15)
                .ok_or_else(|| user_error(400, "La fecha no es válida."))?
                as i64,
            None => super::db::now_ms(),
        };
        let target_id = value("targetId")
            .map(|id| numeric_id(Some(&json!(id)), "El usuario no es válido."))
            .transpose()?;
        let path = format!(
            "/moderation-log?{}",
            pairs
                .iter()
                .map(|(key, value)| format!("{key}={}", encode(value)))
                .collect::<Vec<_>>()
                .join("&")
        );
        match backend::call(Method::GET, &path, None).await {
            Ok(page) => {
                for channel in &channels {
                    let platform = channel.split(':').next().unwrap_or_default();
                    let own: Vec<Value> = page["entries"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter(|entry| entry["platform"] == platform)
                        .cloned()
                        .collect();
                    store::cache_remote(channel, &own);
                }
                Ok(page)
            }
            // Without the server, what is saved in the app.
            Err(e) if super::error_parts(&e).0 >= 500 => {
                tracing::warn!("[Historial] Sin el servidor de Wavyn: {e}");
                let mut local = store::get_entries(
                    &channels,
                    before,
                    value("category"),
                    target_id.as_deref(),
                )?;
                local["errors"] = json!([
                    "No se ha podido conectar con el servidor de Wavyn: se muestra lo guardado en este equipo."
                ]);
                Ok(local)
            }
            Err(e) => Err(e),
        }
    })
    .await
}

/// `{ platform, channelId, entries }`: what the page has seen happen in the channel. To the server, which all the
/// moderators share (and Wavyn-APP, the one of the streamer), and a copy in the app.
async fn moderation_log_add(bytes: Bytes) -> Response {
    respond(async move {
        let body = body(&bytes);
        let (platform, id) = log_channel(body.get("platform"), body.get("channelId"))?;
        // In the app first: if the server fails, the page sends it again (here it isn't saved twice).
        store::add_entries(&format!("{platform}:{id}"), platform, &body["entries"])?;
        backend::call(
            Method::POST,
            "/moderation-log",
            Some(json!({ "platform": platform, "channelId": id, "entries": body["entries"] })),
        )
        .await?;
        Ok(success())
    })
    .await
}

// ── Chat ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/// Sends a message to the chat of a platform or replies to another one (`replyTo`).
async fn chat_send(bytes: Bytes) -> Response {
    respond(async move {
        let body = body(&bytes);
        let platform = any_platform(body.get("platform"))?;
        let message = text(body.get("text"), "El mensaje no puede estar vacío.", 500)?;

        if platform == YOUTUBE {
            let chat = text(
                body.get("liveChatId"),
                "No se conoce el chat en directo de YouTube.",
                500,
            )?;
            youtube::send_message(&chat, &message).await?;
            return Ok(success());
        }

        let channel_id = numeric_id(body.get("channelId"), CHANNEL_REQUIRED)?;
        let reply_to = match body.get("replyTo") {
            Some(Value::String(id)) if !id.is_empty() => Some(text(
                Some(&json!(id)),
                "El mensaje al que respondes no es válido.",
                500,
            )?),
            _ => None,
        };
        if platform == KICK {
            kick::send_message(&channel_id, &message, reply_to.as_deref()).await?;
        } else {
            twitch::send_message(&channel_id, &message, reply_to.as_deref()).await?;
        }
        Ok(success())
    })
    .await
}

/// A command of the chat field (`command`, already read by the page) in the chats given: `{ results }`.
async fn chat_command(bytes: Bytes) -> Response {
    respond(async move {
        let body = body(&bytes);
        let command: ChatCommand = serde_json::from_value(body["command"].clone())
            .map_err(|_| user_error(400, "El comando no es válido."))?;
        let mut targets = Vec::new();
        for item in body["targets"].as_array().into_iter().flatten() {
            let platform = match item["platform"].as_str() {
                Some("twitch") => TWITCH,
                Some("kick") => KICK,
                _ => continue,
            };
            targets.push(CommandTarget {
                platform,
                channel_id: numeric_id(item.get("channelId"), CHANNEL_REQUIRED)?,
                login: text(item.get("login"), CHANNEL_REQUIRED, 50)?,
            });
        }
        if targets.is_empty() {
            return Err(user_error(
                400,
                "Selecciona al menos un chat (Twitch o Kick).",
            ));
        }
        Ok(json!({ "results": commands::run_command(&targets, &command).await }))
    })
    .await
}

// ── Title and category ───────────────────────────────────────────────────────────────────────────────────────────────

fn editable_platform(value: Option<&Value>) -> anyhow::Result<&'static str> {
    moderated_platform(value, "Solo se puede cambiar en Twitch y Kick.")
}

/// The tags: 10 at most, of 25 characters, not repeated; on Twitch, only letters and numbers.
fn read_tags(value: Option<&Value>, platform: &str) -> anyhow::Result<Option<Vec<String>>> {
    let Some(value) = value else {
        return Ok(None);
    };
    let Some(items) = value.as_array() else {
        return Err(user_error(400, "Las etiquetas no son válidas."));
    };
    let mut tags: Vec<String> = Vec::new();
    for item in items {
        let tag = item.as_str().unwrap_or_default().trim();
        let tag = tag.strip_prefix('#').unwrap_or(tag).to_string();
        if tag.is_empty()
            || tags
                .iter()
                .any(|existing| existing.to_lowercase() == tag.to_lowercase())
        {
            continue;
        }
        if tag.chars().count() > 25 {
            return Err(user_error(
                400,
                format!("La etiqueta «{tag}» pasa de 25 caracteres."),
            ));
        }
        if platform == TWITCH && !tag.chars().all(char::is_alphanumeric) {
            return Err(user_error(
                400,
                format!("Las etiquetas de Twitch solo pueden tener letras y números: «{tag}»."),
            ));
        }
        tags.push(tag);
    }
    if tags.len() > 10 {
        return Err(user_error(400, "Como mucho 10 etiquetas."));
    }
    Ok(Some(tags))
}

/// The title and the category of the channel, if the account can change them and, if not, where to do it.
async fn stream_info(Query(query): Params) -> Response {
    respond(async move {
        // YouTube: always the channel of the account itself; only the title of the live.
        if query.get("platform").map(String::as_str) == Some(YOUTUBE) {
            let info = youtube::get_stream_info().await?;
            let live = info["live"].as_bool().unwrap_or(false);
            return Ok(json!({
                "title": info["title"],
                "category": null,
                "tags": null,
                "editable": live,
                "live": live,
                "maxTitle": youtube::MAX_YOUTUBE_TITLE,
                "link": "https://studio.youtube.com",
            }));
        }
        let platform = editable_platform(query.get("platform").map(|p| json!(p)).as_ref())?;
        let channel_id = query_id(&query, "channelId", CHANNEL_REQUIRED)?;
        let login = query_text(&query, "login", CHANNEL_REQUIRED, 50)?;
        let own = accounts::account_id(platform).await? == channel_id;
        let twitch = platform == TWITCH;
        let mut info = if twitch {
            twitch::get_stream_info(&channel_id).await?
        } else {
            kick::get_stream_info(&channel_id).await?
        };
        info["editable"] = json!(own);
        info["maxTitle"] = json!(if twitch {
            twitch::MAX_TWITCH_TITLE
        } else {
            kick::MAX_KICK_TITLE
        });
        info["link"] = json!(if twitch {
            twitch::stream_manager_url(&login)
        } else {
            kick::channel_url(&login)
        });
        Ok(info)
    })
    .await
}

/// Changes the title, the category or the tags in the own channel.
async fn stream_info_update(bytes: Bytes) -> Response {
    respond(async move {
        let body = body(&bytes);
        if body["platform"] == YOUTUBE {
            youtube::update_title(&text(
                body.get("title"),
                "El título no puede estar vacío.",
                140,
            )?)
            .await?;
            return Ok(success());
        }
        let platform = editable_platform(body.get("platform"))?;
        let channel_id = numeric_id(body.get("channelId"), CHANNEL_REQUIRED)?;
        let changes = StreamChanges {
            title: match body.get("title") {
                None => None,
                value => Some(text(value, "El título no puede estar vacío.", 140)?),
            },
            category_id: match body.get("categoryId") {
                None => None,
                value => Some(numeric_id(value, "La categoría no es válida.")?),
            },
            tags: read_tags(body.get("tags"), platform)?,
        };
        if changes.title.is_none() && changes.category_id.is_none() && changes.tags.is_none() {
            return Err(user_error(400, "No hay nada que cambiar."));
        }
        if platform == TWITCH {
            twitch::update_stream_info(&channel_id, &changes).await?;
        } else {
            kick::update_stream_info(&channel_id, &changes).await?;
        }
        Ok(success())
    })
    .await
}

/// The categories of Twitch or Kick that match what was written.
async fn categories(Query(query): Params) -> Response {
    respond(async move {
        let search = query_text(&query, "q", "Escribe el nombre de la categoría.", 100)?;
        let found = match query.get("platform").map(String::as_str) {
            Some("twitch") => twitch::search_categories(&search).await?,
            Some("kick") => kick::search_categories(&search).await?,
            _ => return Err(user_error(400, "Solo se puede buscar en Twitch y Kick.")),
        };
        Ok(json!({ "categories": found }))
    })
    .await
}

// ── Kick ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/// Activates (or renews) the chat of a channel of Kick. The page repeats it before it expires.
async fn kick_chat(bytes: Bytes) -> Response {
    respond(async move {
        kick::open_chat(&numeric_id(
            body(&bytes).get("channelId"),
            CHANNEL_REQUIRED,
        )?)
        .await
    })
    .await
}

/// Channels of Kick that match what is being written.
async fn kick_search(Query(query): Params) -> Response {
    respond(async move {
        let found =
            kick::search_channels(query.get("q").map(String::as_str).unwrap_or_default()).await?;
        Ok(json!(found))
    })
    .await
}

/// The rewards of the channel of Kick of the account (the API doesn't give the ones of other channels).
async fn kick_rewards() -> Response {
    respond(kick::get_rewards()).await
}

async fn kick_reward_create(bytes: Bytes) -> Response {
    respond(async move {
        kick::create_reward(kick::reward_fields(&body(&bytes), true)?).await?;
        Ok(success())
    })
    .await
}

/// `{ id, ...fields }`: changes a reward (also pausing or disabling it).
async fn kick_reward_update(bytes: Bytes) -> Response {
    respond(async move {
        let body = body(&bytes);
        let id = text(body.get("id"), "Falta la recompensa.", 50)?;
        kick::update_reward(&id, kick::reward_fields(&body, false)?).await?;
        Ok(success())
    })
    .await
}

async fn kick_reward_delete(bytes: Bytes) -> Response {
    respond(async move {
        kick::delete_reward(&text(body(&bytes).get("id"), "Falta la recompensa.", 50)?).await?;
        Ok(success())
    })
    .await
}

// ── Twitch ───────────────────────────────────────────────────────────────────────────────────────────────────────────

async fn twitch_badges(Query(query): Params) -> Response {
    respond(
        async move { twitch::get_badges(&query_id(&query, "channelId", CHANNEL_REQUIRED)?).await },
    )
    .await
}

/// The channels the Twitch account moderates.
async fn twitch_channels() -> Response {
    respond(async { Ok(json!(twitch::get_moderated_channels().await?)) }).await
}

/// The chat modes come through the chat itself; the shield mode doesn't.
async fn twitch_shield(Query(query): Params) -> Response {
    respond(async move {
        let shield =
            twitch::get_shield_mode(&query_id(&query, "channelId", CHANNEL_REQUIRED)?).await?;
        Ok(json!({ "shield": shield }))
    })
    .await
}

/// Changes the shield mode or the modes given.
async fn twitch_chat_modes(bytes: Bytes) -> Response {
    respond(async move {
        let body = body(&bytes);
        let channel_id = numeric_id(body.get("channelId"), CHANNEL_REQUIRED)?;
        if let Some(shield) = body["shield"].as_bool() {
            twitch::set_shield_mode(&channel_id, shield).await?;
            return Ok(success());
        }
        let modes = twitch::read_modes(&body)?;
        if modes.is_empty() {
            return Err(user_error(400, "No hay nada que cambiar."));
        }
        twitch::update_chat_modes(&channel_id, &modes).await?;
        Ok(success())
    })
    .await
}

/// Subscribes to the notices of the channel the EventSub connection the page opened.
async fn twitch_events(bytes: Bytes) -> Response {
    respond(async move {
        let body = body(&bytes);
        twitch::subscribe_events(
            &numeric_id(body.get("channelId"), CHANNEL_REQUIRED)?,
            &text(
                body.get("sessionId"),
                "La sesión de EventSub es obligatoria.",
                500,
            )?,
        )
        .await
    })
    .await
}

async fn twitch_pinned(Query(query): Params) -> Response {
    respond(async move {
        let pinned = twitch::get_pinned(&query_id(&query, "channelId", CHANNEL_REQUIRED)?).await?;
        Ok(json!({ "pinned": pinned }))
    })
    .await
}

/// Pins a message of the chat or, without `messageId`, sends a new one (`text`) and pins it.
async fn twitch_pin(bytes: Bytes) -> Response {
    respond(async move {
        let body = body(&bytes);
        let channel_id = numeric_id(body.get("channelId"), CHANNEL_REQUIRED)?;
        // Before sending anything: with a duration that isn't valid, the message would go out without being pinned.
        let duration = twitch::pin_duration(body.get("duration"))?;
        let message_id = match body.get("messageId") {
            Some(Value::String(id)) if !id.is_empty() => {
                text(Some(&json!(id)), MESSAGE_ID_REQUIRED, 500)?
            }
            _ => {
                let message = text(body.get("text"), "El mensaje no puede estar vacío.", 500)?;
                twitch::send_message(&channel_id, &message, None).await?
            }
        };
        twitch::pin_message(&channel_id, &message_id, duration).await?;
        Ok(success())
    })
    .await
}

async fn twitch_unpin(bytes: Bytes) -> Response {
    respond(async move {
        let body = body(&bytes);
        twitch::unpin_message(
            &numeric_id(body.get("channelId"), CHANNEL_REQUIRED)?,
            &text(body.get("messageId"), MESSAGE_ID_REQUIRED, 500)?,
        )
        .await?;
        Ok(success())
    })
    .await
}

/// Twitch only lets the owner of the channel make them from another application.
async fn own_twitch_channel(value: Option<&Value>) -> anyhow::Result<String> {
    let channel_id = numeric_id(value, CHANNEL_REQUIRED)?;
    if accounts::account_id(TWITCH).await? != channel_id {
        return Err(user_error(
            403,
            "Twitch solo deja hacer encuestas y predicciones desde otras aplicaciones al dueño del canal.",
        ));
    }
    Ok(channel_id)
}

async fn twitch_polls(Query(query): Params) -> Response {
    respond(async move {
        let channel_id =
            own_twitch_channel(query.get("channelId").map(|id| json!(id)).as_ref()).await?;
        twitch::get_polls(&channel_id).await
    })
    .await
}

/// Starts a poll (`kind: "poll"`) or a prediction (`kind: "prediction"`).
async fn twitch_poll_create(bytes: Bytes) -> Response {
    respond(async move {
        let body = body(&bytes);
        let channel_id = own_twitch_channel(body.get("channelId")).await?;
        match body["kind"].as_str() {
            Some("poll") => twitch::create_poll(&channel_id, &body).await?,
            Some("prediction") => twitch::create_prediction(&channel_id, &body).await?,
            _ => {
                return Err(user_error(
                    400,
                    "Indica si es una encuesta o una predicción.",
                ));
            }
        }
        Ok(success())
    })
    .await
}

/// Ends the poll or closes, resolves or cancels the prediction (`status`).
async fn twitch_poll_update(bytes: Bytes) -> Response {
    respond(async move {
        let body = body(&bytes);
        let channel_id = own_twitch_channel(body.get("channelId")).await?;
        let id = text(body.get("id"), "Falta la encuesta o la predicción.", 100)?;
        match body["kind"].as_str() {
            Some("poll") => twitch::end_poll(&channel_id, &id, &body["status"]).await?,
            Some("prediction") => {
                twitch::update_prediction(&channel_id, &id, &body["status"], &body["winner"])
                    .await?
            }
            _ => {
                return Err(user_error(
                    400,
                    "Indica si es una encuesta o una predicción.",
                ));
            }
        }
        Ok(success())
    })
    .await
}

async fn twitch_unban_requests(Query(query): Params) -> Response {
    respond(async move {
        let requests =
            twitch::get_unban_requests(&query_id(&query, "channelId", CHANNEL_REQUIRED)?).await?;
        Ok(json!({ "requests": requests }))
    })
    .await
}

/// `{ id, approve, resolution? }`: accepts or rejects a request.
async fn twitch_unban_resolve(bytes: Bytes) -> Response {
    respond(async move {
        let body = body(&bytes);
        let Some(approve) = body["approve"].as_bool() else {
            return Err(user_error(400, "Indica si se acepta o se rechaza."));
        };
        let resolution: Option<String> = body["resolution"]
            .as_str()
            .map(|text| text.chars().take(500).collect());
        twitch::resolve_unban_request(
            &numeric_id(body.get("channelId"), CHANNEL_REQUIRED)?,
            &text(body.get("id"), "Falta la solicitud de desbaneo.", 100)?,
            approve,
            resolution.as_deref(),
        )
        .await?;
        Ok(success())
    })
    .await
}

async fn twitch_blocked_terms(Query(query): Params) -> Response {
    respond(async move {
        let terms =
            twitch::get_blocked_terms(&query_id(&query, "channelId", CHANNEL_REQUIRED)?).await?;
        Ok(json!({ "terms": terms }))
    })
    .await
}

async fn twitch_blocked_term_add(bytes: Bytes) -> Response {
    respond(async move {
        let body = body(&bytes);
        twitch::add_blocked_term(
            &numeric_id(body.get("channelId"), CHANNEL_REQUIRED)?,
            &text(body.get("text"), "Escribe el término.", 500)?,
        )
        .await?;
        Ok(success())
    })
    .await
}

async fn twitch_blocked_term_remove(bytes: Bytes) -> Response {
    respond(async move {
        let body = body(&bytes);
        twitch::remove_blocked_term(
            &numeric_id(body.get("channelId"), CHANNEL_REQUIRED)?,
            &text(body.get("id"), "Falta el término.", 100)?,
        )
        .await?;
        Ok(success())
    })
    .await
}

/// Public data of a channel (the one of origin in a shared chat).
async fn twitch_user(Query(query): Params) -> Response {
    respond(async move {
        let id = query_id(&query, "id", CHANNEL_REQUIRED)?;
        Ok(twitch::get_users(&[id])
            .await?
            .into_iter()
            .next()
            .unwrap_or(Value::Null))
    })
    .await
}

// ── YouTube ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/// New messages of the live chat since `pageToken`.
async fn youtube_chat(Query(query): Params) -> Response {
    respond(async move {
        let chat = query_text(&query, "liveChatId", "El chat es obligatorio.", 500)?;
        youtube::get_messages(&chat, query.get("pageToken").map(String::as_str)).await
    })
    .await
}

/// The chat of the live the account has active. Null if it isn't live.
async fn youtube_live() -> Response {
    respond(async { Ok(json!({ "liveChatId": youtube::get_live_chat_id().await? })) }).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fields() {
        assert_eq!(text(Some(&json!("  hola ")), "x", 10).unwrap(), "hola");
        assert!(text(Some(&json!("")), "x", 10).is_err());
        assert!(text(Some(&json!("demasiado largo")), "x", 5).is_err());
        assert_eq!(numeric_id(Some(&json!("123")), "x").unwrap(), "123");
        assert!(numeric_id(Some(&json!(123)), "x").is_err());
        assert!(numeric_id(Some(&json!("12a")), "x").is_err());
    }

    #[test]
    fn tags() {
        let tags = read_tags(
            Some(&json!(["#Español", "español", " Juegos ", ""])),
            TWITCH,
        )
        .unwrap();
        assert_eq!(
            tags,
            Some(vec!["Español".to_string(), "Juegos".to_string()])
        );
        assert!(read_tags(Some(&json!(["con espacio"])), TWITCH).is_err());
        assert!(read_tags(Some(&json!(["con espacio"])), KICK).is_ok());
        assert!(read_tags(Some(&json!("no")), KICK).is_err());
        assert_eq!(read_tags(None, KICK).unwrap(), None);
    }
}
