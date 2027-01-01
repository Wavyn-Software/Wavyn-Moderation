//! Twitch (Helix) with the account connected: the channels it moderates, the streams, the moderation actions, the chat
//! modes, the polls... (src/.server/twitch.ts of the web).

use crate::i18n::tr;
use std::collections::HashSet;
use std::time::Duration;

use reqwest::Method;
use serde_json::{Map, Value, json};

use super::platform::{self, with_query};
use super::{TWITCH, accounts, http, user_error};

const TWITCH_API: &str = "https://api.twitch.tv/helix";

/// The limit of characters of the title on Twitch.
pub const MAX_TWITCH_TITLE: usize = 140;

/// The limits of the chat modes.
pub const SLOW_SECONDS: (i64, i64) = (3, 120);
pub const MAX_FOLLOWER_MINUTES: i64 = 129_600;

/// Where the owner of the channel and its editors change the title and the category.
pub fn stream_manager_url(login: &str) -> String {
    format!(
        "https://dashboard.twitch.tv/u/{}/stream-manager",
        percent_encoding::utf8_percent_encode(login, percent_encoding::NON_ALPHANUMERIC)
    )
}

/// A page of Helix: its `data` and the cursor of the next one.
pub struct Page {
    pub data: Vec<Value>,
    pub cursor: Option<String>,
}

type Query<'a> = Vec<(&'a str, String)>;

async fn request(
    method: Method,
    path: &str,
    query: &[(&str, String)],
    body: Option<Value>,
) -> anyhow::Result<Page> {
    let url = with_query(&format!("{TWITCH_API}{path}"), query);
    let answer = platform::send(TWITCH, method, &url, body.as_ref()).await?;
    if !answer.ok() {
        let details = answer.body["message"].as_str().unwrap_or_default();
        return Err(match answer.status {
            401 => user_error(
                409,
                tr!("moderation.desktop.twitch.yourTwitchAccountIsMissingPermissionsReconnect"),
            ),
            403 => user_error(
                403,
                tr!(
                    "moderation.desktop.twitch.twitchDeniedTheActionCheckThatYou",
                    details = details
                )
                .trim()
                .to_string(),
            ),
            status => user_error(
                if status == 429 { 429 } else { 502 },
                tr!(
                    "moderation.desktop.twitch.twitchError",
                    status = status,
                    details = if details.is_empty() {
                        tr!("moderation.desktop.kick.noDetails")
                    } else {
                        details
                    }
                ),
            ),
        });
    }
    Ok(Page {
        data: answer.body["data"].as_array().cloned().unwrap_or_default(),
        cursor: answer.body["pagination"]["cursor"]
            .as_str()
            .filter(|cursor| !cursor.is_empty())
            .map(String::from),
    })
}

async fn get(path: &str, query: &[(&str, String)]) -> anyhow::Result<Page> {
    request(Method::GET, path, query, None).await
}

fn text(value: &Value) -> String {
    value.as_str().unwrap_or_default().to_string()
}

/// The parameters of the moderation actions: the channel and who moderates.
async fn moderator(channel_id: &str) -> anyhow::Result<Query<'static>> {
    let account_id = accounts::account_id(TWITCH).await?;
    Ok(vec![
        ("broadcaster_id", channel_id.to_string()),
        ("moderator_id", account_id),
    ])
}

fn channel_of(user: &Value) -> Value {
    json!({
        "id": text(&user["id"]),
        "login": text(&user["login"]),
        "name": text(&user["display_name"]),
        "avatarUrl": user["profile_image_url"].as_str().filter(|url| !url.is_empty()),
    })
}

pub async fn get_users(ids: &[String]) -> anyhow::Result<Vec<Value>> {
    let mut users = Vec::new();
    // Twitch accepts 100 a request.
    for chunk in ids.chunks(100) {
        let query: Query = chunk.iter().map(|id| ("id", id.clone())).collect();
        users.extend(get("/users", &query).await?.data.iter().map(channel_of));
    }
    Ok(users)
}

/// The ids of the channels the account moderates (without its own).
pub async fn get_moderated_ids() -> anyhow::Result<Vec<String>> {
    let account_id = accounts::account_id(TWITCH).await?;
    let mut ids = Vec::new();
    let mut after: Option<String> = None;
    loop {
        let mut query: Query = vec![("user_id", account_id.clone()), ("first", "100".into())];
        if let Some(cursor) = &after {
            query.push(("after", cursor.clone()));
        }
        let page = get("/moderation/channels", &query).await?;
        ids.extend(
            page.data
                .iter()
                .map(|channel| text(&channel["broadcaster_id"])),
        );
        after = page.cursor;
        if after.is_none() {
            break;
        }
    }
    Ok(ids)
}

fn by_name(a: &Value, b: &Value) -> std::cmp::Ordering {
    let name = |value: &Value| value["name"].as_str().unwrap_or_default().to_lowercase();
    name(a).cmp(&name(b))
}

/// The channels the account moderates (without its own), by name.
pub async fn get_moderated_channels() -> anyhow::Result<Vec<Value>> {
    let mut channels = get_users(&get_moderated_ids().await?).await?;
    channels.sort_by(by_name);
    Ok(channels)
}

/// The ones of those channels that are live.
pub async fn get_streams(channel_ids: &[String]) -> anyhow::Result<Vec<Value>> {
    let mut streams = Vec::new();
    for chunk in channel_ids.chunks(100) {
        let mut query: Query = chunk.iter().map(|id| ("user_id", id.clone())).collect();
        query.push(("first", "100".into()));
        streams.extend(get("/streams", &query).await?.data);
    }
    let ids: Vec<String> = streams
        .iter()
        .map(|stream| text(&stream["user_id"]))
        .collect();
    let users = get_users(&ids).await?;
    Ok(streams
        .iter()
        .map(|stream| {
            let id = text(&stream["user_id"]);
            json!({
                "channel": {
                    "id": id,
                    "login": text(&stream["user_login"]),
                    "name": text(&stream["user_name"]),
                    "avatarUrl": users.iter().find(|user| user["id"] == id.as_str()).map(|user| user["avatarUrl"].clone()),
                },
                "title": text(&stream["title"]),
                "category": stream["game_name"].as_str().filter(|name| !name.is_empty()),
                "viewers": stream["viewer_count"].as_i64().unwrap_or(0),
                "startedAt": text(&stream["started_at"]),
                "thumbnailUrl": text(&stream["thumbnail_url"]).replace("{width}x{height}", "640x360"),
            })
        })
        .collect())
}

/// The pictures of the global badges and the ones of the channel, by `set/version`.
pub async fn get_badges(channel_id: &str) -> anyhow::Result<Value> {
    let query = [("broadcaster_id", channel_id.to_string())];
    let (global, channel) =
        tokio::try_join!(get("/chat/badges/global", &[]), get("/chat/badges", &query))?;
    let mut badges = Map::new();
    for set in global.data.iter().chain(&channel.data) {
        let set_id = text(&set["set_id"]);
        for version in set["versions"].as_array().into_iter().flatten() {
            badges.insert(
                format!("{set_id}/{}", text(&version["id"])),
                version["image_url_2x"].clone(),
            );
        }
    }
    Ok(Value::Object(badges))
}

/// The emotes of the channel and the global ones, for the picker of the chat.
pub async fn get_emotes(channel_id: &str) -> anyhow::Result<Value> {
    let query = [("broadcaster_id", channel_id.to_string())];
    let (channel, global) =
        tokio::try_join!(get("/chat/emotes", &query), get("/chat/emotes/global", &[]))?;
    let list = |page: &Page| -> Vec<Value> {
        page.data
            .iter()
            .map(|emote| {
                let id = text(&emote["id"]);
                json!({
                    "name": text(&emote["name"]),
                    "imageUrl": format!("https://static-cdn.jtvnw.net/emoticons/v2/{id}/default/dark/2.0"),
                    "id": id,
                })
            })
            .collect()
    };
    Ok(json!({ "channel": list(&channel), "global": list(&global) }))
}

/// The permissions the account connected has.
async fn get_scopes() -> anyhow::Result<Vec<String>> {
    let credentials = accounts::credentials(TWITCH, None).await?;
    let response = http()
        .get("https://id.twitch.tv/oauth2/validate")
        .header(
            "Authorization",
            format!("OAuth {}", credentials.access_token),
        )
        .timeout(Duration::from_secs(15))
        .send()
        .await?;
    if !response.status().is_success() {
        anyhow::bail!(tr!(
            "desktop.twitch.twitchDidntValidateTheTokenHttp",
            status = response.status()
        ));
    }
    let data: Value = response.json().await?;
    Ok(data["scopes"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(String::from)
        .collect())
}

fn parse_date(value: &Value) -> Option<i64> {
    parse_millis(value.as_str()?)
}

/// Milliseconds of an RFC 3339 date in UTC (2024-01-02T03:04:05Z, or with fractions).
pub fn parse_millis(text: &str) -> Option<i64> {
    let (date, time) = text.split_once('T')?;
    let mut date_parts = date.split('-').map(|part| part.parse::<i64>().ok());
    let (year, month, day) = (
        date_parts.next()??,
        date_parts.next()??,
        date_parts.next()??,
    );
    let time = time.trim_end_matches('Z');
    let time = time.split(['+']).next()?;
    let mut time_parts = time.split(':');
    let hour: i64 = time_parts.next()?.parse().ok()?;
    let minute: i64 = time_parts.next()?.parse().ok()?;
    let seconds: f64 = time_parts.next().unwrap_or("0").parse().ok()?;
    // Days from 1970-01-01 (the algorithm of Howard Hinnant).
    let (y, m) = if month <= 2 {
        (year - 1, month + 9)
    } else {
        (year, month - 3)
    };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * m + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    Some(((days * 86_400 + hour * 3600 + minute * 60) as f64 * 1000.0 + seconds * 1000.0) as i64)
}

/// The data of a user of the chat and since when they follow the channel.
pub async fn get_viewer(channel_id: &str, viewer_id: &str) -> anyhow::Result<Value> {
    let page = get("/users", &[("id", viewer_id.to_string())]).await?;
    let viewer = page.data.first().cloned().unwrap_or(Value::Null);
    let mut info = json!({
        "avatarUrl": viewer["profile_image_url"].as_str().filter(|url| !url.is_empty()),
        "createdAt": parse_date(&viewer["created_at"]),
    });
    // Without the permission, Twitch doesn't give an error: it answers as if they didn't follow it.
    match get_scopes().await {
        Ok(scopes)
            if !scopes
                .iter()
                .any(|scope| scope == "moderator:read:followers") =>
        {
            info["needsReconnect"] = json!(true);
            return Ok(info);
        }
        Ok(_) => {}
        Err(e) => {
            tracing::warn!("[Twitch] No se pudo saber si el usuario sigue el canal: {e}");
            return Ok(info);
        }
    }
    match get(
        "/channels/followers",
        &[
            ("broadcaster_id", channel_id.to_string()),
            ("user_id", viewer_id.to_string()),
        ],
    )
    .await
    {
        Ok(followers) => {
            info["followedAt"] = json!(
                followers
                    .data
                    .first()
                    .and_then(|follower| parse_date(&follower["followed_at"]))
            );
        }
        Err(e) => tracing::warn!("[Twitch] No se pudo saber si el usuario sigue el canal: {e}"),
    }
    Ok(info)
}

pub async fn delete_message(channel_id: &str, message_id: &str) -> anyhow::Result<()> {
    let mut query = moderator(channel_id).await?;
    query.push(("message_id", message_id.to_string()));
    request(Method::DELETE, "/moderation/chat", &query, None).await?;
    Ok(())
}

/// Without `duration` (seconds), it is a permanent ban.
pub async fn ban_user(
    channel_id: &str,
    target_id: &str,
    duration: Option<i64>,
    reason: Option<&str>,
) -> anyhow::Result<()> {
    if let Some(duration) = duration
        && !(1..=1_209_600).contains(&duration)
    {
        return Err(user_error(
            400,
            tr!("desktop.twitch.theTimeoutMustLastBetween1Second"),
        ));
    }
    request(
        Method::POST,
        "/moderation/bans",
        &moderator(channel_id).await?,
        Some(json!({ "data": { "user_id": target_id, "duration": duration, "reason": reason } })),
    )
    .await?;
    Ok(())
}

pub async fn warn_user(channel_id: &str, target_id: &str, reason: &str) -> anyhow::Result<()> {
    request(
        Method::POST,
        "/moderation/warnings",
        &moderator(channel_id).await?,
        Some(json!({ "data": { "user_id": target_id, "reason": reason } })),
    )
    .await?;
    Ok(())
}

pub async fn resolve_automod(message_id: &str, action: &str) -> anyhow::Result<()> {
    let account_id = accounts::account_id(TWITCH).await?;
    request(
        Method::POST,
        "/moderation/automod/message",
        &[],
        Some(json!({ "user_id": account_id, "msg_id": message_id, "action": action })),
    )
    .await?;
    Ok(())
}

/// Subscribes to the notices of the channel the EventSub WebSocket the page opened: it only sends the id of the session,
/// so the token doesn't leave the app. Says the ones that won't arrive.
pub async fn subscribe_events(channel_id: &str, session_id: &str) -> anyhow::Result<Value> {
    let account_id = accounts::account_id(TWITCH).await?;
    let moderator_condition =
        json!({ "broadcaster_user_id": channel_id, "moderator_user_id": account_id });
    let subscribe = |kind: &str, version: &str, condition: &Value| {
        let body = json!({
            "type": kind,
            "version": version,
            "condition": condition,
            "transport": { "method": "websocket", "session_id": session_id },
        });
        async move { request(Method::POST, "/eventsub/subscriptions", &[], Some(body)).await }
    };
    async fn optional(label: &str, results: Vec<anyhow::Result<Page>>) -> bool {
        match results.into_iter().find_map(Result::err) {
            None => true,
            Some(e) => {
                tracing::warn!("[Twitch] Sin avisos de {label}: {e}");
                false
            }
        }
    }

    let follows = optional(
        "seguidores",
        vec![subscribe("channel.follow", "2", &moderator_condition).await],
    );
    let moderation = optional(
        "moderación",
        vec![subscribe("channel.moderate", "2", &moderator_condition).await],
    );
    let shield = optional(
        "modo escudo",
        vec![
            subscribe("channel.shield_mode.begin", "1", &moderator_condition).await,
            subscribe("channel.shield_mode.end", "1", &moderator_condition).await,
        ],
    );
    let (follows, moderation, shield) = tokio::join!(follows, moderation, shield);

    // Only the ones of the own channel: Twitch doesn't give them to the moderators.
    let rewards = if channel_id != account_id {
        "text"
    } else {
        let kind = "channel.channel_points_custom_reward_redemption";
        let condition = json!({ "broadcaster_user_id": channel_id });
        let ok = optional(
            "recompensas",
            vec![
                subscribe(&format!("{kind}.add"), "1", &condition).await,
                subscribe(&format!("{kind}.update"), "1", &condition).await,
            ],
        )
        .await;
        if ok {
            "all"
        } else {
            // It also fails if the channel has no points, and that isn't fixed connecting the account again.
            match get_scopes().await {
                Ok(scopes)
                    if !scopes.iter().any(|scope| {
                        scope == "channel:read:redemptions" || scope == "channel:manage:redemptions"
                    }) =>
                {
                    "reconnect"
                }
                _ => "text",
            }
        }
    };

    subscribe("automod.message.hold", "1", &moderator_condition).await?;
    subscribe("automod.message.update", "1", &moderator_condition).await?;

    Ok(
        json!({ "follows": follows, "moderation": moderation, "shield": shield, "rewards": rewards }),
    )
}

/// The chat modes to change; `Some(None)` turns a mode with a value off.
#[derive(Default)]
pub struct ChatModes {
    pub slow: Option<Option<i64>>,
    pub followers: Option<Option<i64>>,
    pub subscribers: Option<bool>,
    pub emotes: Option<bool>,
    pub unique: Option<bool>,
}

impl ChatModes {
    pub fn is_empty(&self) -> bool {
        self.slow.is_none()
            && self.followers.is_none()
            && self.subscribers.is_none()
            && self.emotes.is_none()
            && self.unique.is_none()
    }
}

/// A number between those limits, or None (null) to turn the mode off.
fn read_limit(value: &Value, min: i64, max: i64, message: &str) -> anyhow::Result<Option<i64>> {
    if value.is_null() {
        return Ok(None);
    }
    match value.as_i64() {
        Some(number) if value.is_i64() || value.is_u64() => {
            if (min..=max).contains(&number) {
                Ok(Some(number))
            } else {
                Err(user_error(400, message))
            }
        }
        _ => Err(user_error(400, message)),
    }
}

/// The modes of the body (`{ slow, followers, subscribers, emotes, unique }`), checked.
pub fn read_modes(body: &Value) -> anyhow::Result<ChatModes> {
    let mut modes = ChatModes::default();
    if let Some(slow) = body.get("slow") {
        let (min, max) = SLOW_SECONDS;
        modes.slow = Some(read_limit(
            slow,
            min,
            max,
            &tr!(
                "moderation.desktop.twitch.slowModeMustBeBetweenAndSeconds",
                min = min,
                max = max
            ),
        )?);
    }
    if let Some(followers) = body.get("followers") {
        modes.followers = Some(read_limit(
            followers,
            0,
            MAX_FOLLOWER_MINUTES,
            tr!("desktop.twitch.theFollowerTimeCantBeLongerThan"),
        )?);
    }
    for (key, slot) in [
        ("subscribers", &mut modes.subscribers),
        ("emotes", &mut modes.emotes),
        ("unique", &mut modes.unique),
    ] {
        if let Some(value) = body.get(key) {
            *slot = Some(
                value
                    .as_bool()
                    .ok_or_else(|| user_error(400, tr!("desktop.twitch.theChatModeIsNotValid")))?,
            );
        }
    }
    Ok(modes)
}

/// Changes the chat modes given.
pub async fn update_chat_modes(channel_id: &str, modes: &ChatModes) -> anyhow::Result<()> {
    let mut body = Map::new();
    if let Some(value) = modes.subscribers {
        body.insert("subscriber_mode".into(), json!(value));
    }
    if let Some(value) = modes.emotes {
        body.insert("emote_mode".into(), json!(value));
    }
    if let Some(value) = modes.unique {
        body.insert("unique_chat_mode".into(), json!(value));
    }
    if let Some(slow) = modes.slow {
        body.insert("slow_mode".into(), json!(slow.is_some()));
        if let Some(seconds) = slow {
            body.insert("slow_mode_wait_time".into(), json!(seconds));
        }
    }
    if let Some(followers) = modes.followers {
        body.insert("follower_mode".into(), json!(followers.is_some()));
        if let Some(minutes) = followers {
            body.insert("follower_mode_duration".into(), json!(minutes));
        }
    }
    request(
        Method::PATCH,
        "/chat/settings",
        &moderator(channel_id).await?,
        Some(Value::Object(body)),
    )
    .await?;
    Ok(())
}

pub async fn get_shield_mode(channel_id: &str) -> anyhow::Result<bool> {
    let page = get("/moderation/shield_mode", &moderator(channel_id).await?).await?;
    Ok(page
        .data
        .first()
        .and_then(|mode| mode["is_active"].as_bool())
        .unwrap_or(false))
}

pub async fn set_shield_mode(channel_id: &str, active: bool) -> anyhow::Result<()> {
    request(
        Method::PUT,
        "/moderation/shield_mode",
        &moderator(channel_id).await?,
        Some(json!({ "is_active": active })),
    )
    .await?;
    Ok(())
}

/// Sends a message (or a reply to `reply_to`): its id.
pub async fn send_message(
    channel_id: &str,
    message: &str,
    reply_to: Option<&str>,
) -> anyhow::Result<String> {
    let account_id = accounts::account_id(TWITCH).await?;
    let page = request(
        Method::POST,
        "/chat/messages",
        &[],
        Some(json!({
            "broadcaster_id": channel_id,
            "sender_id": account_id,
            "message": message,
            "reply_parent_message_id": reply_to,
        })),
    )
    .await?;
    let sent = page.data.first().cloned().unwrap_or(Value::Null);
    if sent["is_sent"].as_bool() != Some(true) {
        let reason = sent["drop_reason"]["message"].as_str().unwrap_or_default();
        return Err(user_error(
            422,
            tr!(
                "moderation.desktop.twitch.twitchDidntSendTheMessage",
                reason = reason
            )
            .trim()
            .to_string(),
        ));
    }
    Ok(text(&sent["message_id"]))
}

pub async fn get_pinned(channel_id: &str) -> anyhow::Result<Value> {
    let page = get("/chat/pins", &moderator(channel_id).await?).await?;
    Ok(match page.data.first() {
        Some(pinned) => json!({
            "messageId": text(&pinned["message_id"]),
            "text": text(&pinned["message"]["text"]),
            "senderName": text(&pinned["sender_user_name"]),
            "endsAt": pinned["ends_at"].as_str(),
        }),
        None => Value::Null,
    })
}

/// The duration of a pinned message; without it, until the stream ends.
pub fn pin_duration(value: Option<&Value>) -> anyhow::Result<Option<i64>> {
    match value {
        None | Some(Value::Null) => Ok(None),
        Some(value) => match value.as_i64() {
            Some(seconds) if (30..=1800).contains(&seconds) => Ok(Some(seconds)),
            _ => Err(user_error(
                400,
                tr!("desktop.twitch.theDurationMustBeBetween30Seconds"),
            )),
        },
    }
}

pub async fn pin_message(
    channel_id: &str,
    message_id: &str,
    duration: Option<i64>,
) -> anyhow::Result<()> {
    let mut query = moderator(channel_id).await?;
    query.push(("message_id", message_id.to_string()));
    if let Some(duration) = duration {
        query.push(("duration_seconds", duration.to_string()));
    }
    request(Method::PUT, "/chat/pins", &query, None).await?;
    Ok(())
}

pub async fn unpin_message(channel_id: &str, message_id: &str) -> anyhow::Result<()> {
    let mut query = moderator(channel_id).await?;
    query.push(("message_id", message_id.to_string()));
    request(Method::DELETE, "/chat/pins", &query, None).await?;
    Ok(())
}

/// Removes the ban or the timeout of a user.
pub async fn unban_user(channel_id: &str, target_id: &str) -> anyhow::Result<()> {
    let mut query = moderator(channel_id).await?;
    query.push(("user_id", target_id.to_string()));
    request(Method::DELETE, "/moderation/bans", &query, None).await?;
    Ok(())
}

/// Deletes every message of the chat.
pub async fn clear_chat(channel_id: &str) -> anyhow::Result<()> {
    request(
        Method::DELETE,
        "/moderation/chat",
        &moderator(channel_id).await?,
        None,
    )
    .await?;
    Ok(())
}

/// The id of a user by their name, or None if it doesn't exist.
pub async fn get_user_id_by_login(login: &str) -> anyhow::Result<Option<String>> {
    let page = get("/users", &[("login", login.to_lowercase())]).await?;
    Ok(page.data.first().map(|user| text(&user["id"])))
}

/// Sends a highlighted announcement to the chat.
pub async fn send_announcement(channel_id: &str, message: &str, color: &str) -> anyhow::Result<()> {
    request(
        Method::POST,
        "/chat/announcements",
        &moderator(channel_id).await?,
        Some(json!({ "message": message, "color": color })),
    )
    .await?;
    Ok(())
}

/// The title and the category of the channel. Anyone can see them.
pub async fn get_stream_info(channel_id: &str) -> anyhow::Result<Value> {
    let page = get("/channels", &[("broadcaster_id", channel_id.to_string())]).await?;
    let channel = page.data.first().cloned().unwrap_or(Value::Null);
    let game_id = text(&channel["game_id"]);
    Ok(json!({
        "title": text(&channel["title"]),
        "category": if game_id.is_empty() { Value::Null } else { json!({ "id": game_id, "name": text(&channel["game_name"]) }) },
        "tags": channel["tags"].as_array().cloned().unwrap_or_default(),
    }))
}

/// Changes to the title, the category or the tags.
#[derive(Default)]
pub struct StreamChanges {
    pub title: Option<String>,
    pub category_id: Option<String>,
    pub tags: Option<Vec<String>>,
}

/// Only the owner of the channel can change them from another application: Twitch doesn't let the moderators.
pub async fn update_stream_info(channel_id: &str, changes: &StreamChanges) -> anyhow::Result<()> {
    if channel_id != accounts::account_id(TWITCH).await? {
        return Err(user_error(
            403,
            tr!("moderation.desktop.twitch.twitchOnlyLetsTheChannelOwnerChange"),
        ));
    }
    if let Some(title) = &changes.title
        && title.chars().count() > MAX_TWITCH_TITLE
    {
        return Err(user_error(
            400,
            tr!(
                "moderation.desktop.twitch.theTwitchTitleCantBeLongerThan",
                max = MAX_TWITCH_TITLE
            ),
        ));
    }
    let mut body = Map::new();
    if let Some(title) = &changes.title {
        body.insert("title".into(), json!(title));
    }
    if let Some(category) = &changes.category_id {
        body.insert("game_id".into(), json!(category));
    }
    if let Some(tags) = &changes.tags {
        body.insert("tags".into(), json!(tags));
    }
    request(
        Method::PATCH,
        "/channels",
        &[("broadcaster_id", channel_id.to_string())],
        Some(Value::Object(body)),
    )
    .await?;
    Ok(())
}

pub async fn search_categories(query: &str) -> anyhow::Result<Vec<Value>> {
    let page = get(
        "/search/categories",
        &[("query", query.to_string()), ("first", "10".into())],
    )
    .await?;
    Ok(page
        .data
        .iter()
        .map(|category| {
            json!({
                "id": text(&category["id"]),
                "name": text(&category["name"]),
                "image": category["box_art_url"].as_str().filter(|url| !url.is_empty()).map(|url| url.replace("52x72", "104x144")),
            })
        })
        .collect())
}

/// Recommends another channel in the chat (a shoutout). Twitch lets one every 2 minutes.
pub async fn shoutout(channel_id: &str, target_id: &str) -> anyhow::Result<()> {
    let account_id = accounts::account_id(TWITCH).await?;
    request(
        Method::POST,
        "/chat/shoutouts",
        &[
            ("from_broadcaster_id", channel_id.to_string()),
            ("to_broadcaster_id", target_id.to_string()),
            ("moderator_id", account_id),
        ],
        None,
    )
    .await?;
    Ok(())
}

/// Marks the current moment of the stream.
pub async fn create_marker(channel_id: &str, description: Option<&str>) -> anyhow::Result<()> {
    if description.is_some_and(|text| text.chars().count() > 140) {
        return Err(user_error(
            400,
            tr!("desktop.twitch.theMarkerNoteCantBeLongerThan"),
        ));
    }
    request(
        Method::POST,
        "/streams/markers",
        &[],
        Some(json!({ "user_id": channel_id, "description": description })),
    )
    .await?;
    Ok(())
}

/// The lengths of a commercial break Twitch accepts.
const COMMERCIAL_LENGTHS: [i64; 6] = [30, 60, 90, 120, 150, 180];

pub async fn start_commercial(channel_id: &str, length: i64) -> anyhow::Result<()> {
    if !COMMERCIAL_LENGTHS.contains(&length) {
        return Err(user_error(
            400,
            tr!("desktop.twitch.theAdBreakMustLast3060"),
        ));
    }
    request(
        Method::POST,
        "/channels/commercial",
        &[],
        Some(json!({ "broadcaster_id": channel_id, "length": length })),
    )
    .await?;
    Ok(())
}

/// Prepares a raid: Twitch sends the viewers after 90 seconds or when it is confirmed on Twitch.
pub async fn start_raid(channel_id: &str, target_id: &str) -> anyhow::Result<()> {
    request(
        Method::POST,
        "/raids",
        &[
            ("from_broadcaster_id", channel_id.to_string()),
            ("to_broadcaster_id", target_id.to_string()),
        ],
        None,
    )
    .await?;
    Ok(())
}

pub async fn cancel_raid(channel_id: &str) -> anyhow::Result<()> {
    request(
        Method::DELETE,
        "/raids",
        &[("broadcaster_id", channel_id.to_string())],
        None,
    )
    .await?;
    Ok(())
}

pub async fn set_vip(channel_id: &str, target_id: &str, vip: bool) -> anyhow::Result<()> {
    request(
        if vip { Method::POST } else { Method::DELETE },
        "/channels/vips",
        &[
            ("broadcaster_id", channel_id.to_string()),
            ("user_id", target_id.to_string()),
        ],
        None,
    )
    .await?;
    Ok(())
}

pub async fn set_moderator(
    channel_id: &str,
    target_id: &str,
    moderator: bool,
) -> anyhow::Result<()> {
    request(
        if moderator {
            Method::POST
        } else {
            Method::DELETE
        },
        "/moderation/moderators",
        &[
            ("broadcaster_id", channel_id.to_string()),
            ("user_id", target_id.to_string()),
        ],
        None,
    )
    .await?;
    Ok(())
}

/// Creates a clip of the last seconds of the stream: its address.
pub async fn create_clip(channel_id: &str) -> anyhow::Result<String> {
    let page = request(
        Method::POST,
        "/clips",
        &[("broadcaster_id", channel_id.to_string())],
        None,
    )
    .await?;
    let id = page
        .data
        .first()
        .map(|clip| text(&clip["id"]))
        .unwrap_or_default();
    if id.is_empty() {
        return Err(user_error(
            502,
            tr!("desktop.twitch.twitchDidntCreateTheClip"),
        ));
    }
    Ok(format!("https://clips.twitch.tv/{id}"))
}

/// The last poll and the last prediction of the channel.
pub async fn get_polls(channel_id: &str) -> anyhow::Result<Value> {
    let query = [
        ("broadcaster_id", channel_id.to_string()),
        ("first", "1".into()),
    ];
    let (polls, predictions) =
        tokio::try_join!(get("/polls", &query), get("/predictions", &query))?;
    let poll = polls.data.first().map(|poll| {
        json!({
            "id": text(&poll["id"]),
            "title": text(&poll["title"]),
            "status": text(&poll["status"]),
            "startedAt": poll["started_at"].as_str(),
            "duration": poll["duration"].as_i64().unwrap_or(0),
            "choices": poll["choices"].as_array().into_iter().flatten().map(|choice| json!({
                "id": text(&choice["id"]),
                "title": text(&choice["title"]),
                "votes": choice["votes"].as_i64().unwrap_or(0),
            })).collect::<Vec<_>>(),
        })
    });
    let prediction = predictions.data.first().map(|prediction| {
        json!({
            "id": text(&prediction["id"]),
            "title": text(&prediction["title"]),
            "status": text(&prediction["status"]),
            "startedAt": prediction["created_at"].as_str(),
            "window": prediction["prediction_window"].as_i64().unwrap_or(0),
            "winnerId": prediction["winning_outcome_id"].as_str(),
            "outcomes": prediction["outcomes"].as_array().into_iter().flatten().map(|outcome| json!({
                "id": text(&outcome["id"]),
                "title": text(&outcome["title"]),
                "users": outcome["users"].as_i64().unwrap_or(0),
                "points": outcome["channel_points"].as_i64().unwrap_or(0),
                "color": text(&outcome["color"]),
            })).collect::<Vec<_>>(),
        })
    });
    Ok(json!({ "poll": poll, "prediction": prediction }))
}

/// The options of a poll or prediction: from `min` to `max`, of 25 characters at most.
fn poll_options(
    value: &Value,
    min: usize,
    max: usize,
    what: fn(usize, usize) -> String,
) -> anyhow::Result<Vec<Value>> {
    let list: Vec<String> = value
        .as_array()
        .into_iter()
        .flatten()
        .map(|item| item.as_str().unwrap_or_default().trim().to_string())
        .filter(|item| !item.is_empty())
        .collect();
    if list.len() < min || list.len() > max {
        return Err(user_error(400, what(min, max)));
    }
    if list.iter().any(|item| item.chars().count() > 25) {
        return Err(user_error(
            400,
            tr!("desktop.twitch.eachChoiceCanHave25CharactersAt"),
        ));
    }
    Ok(list
        .into_iter()
        .map(|title| json!({ "title": title }))
        .collect())
}

fn poll_title(value: &Value, max: usize) -> anyhow::Result<String> {
    let title = value.as_str().unwrap_or_default().trim().to_string();
    if title.is_empty() {
        return Err(user_error(400, tr!("desktop.twitch.enterTheQuestion")));
    }
    if title.chars().count() > max {
        return Err(user_error(
            400,
            tr!(
                "desktop.twitch.theQuestionCanHaveCharactersAtMost",
                max = max
            ),
        ));
    }
    Ok(title)
}

/// `Number(value)` of JavaScript, for the numbers of a form (also as text).
fn number(value: &Value) -> Option<f64> {
    match value {
        Value::Number(number) => number.as_f64(),
        Value::String(text) => text.trim().parse().ok(),
        _ => None,
    }
}

fn integer_between(value: &Value, min: i64, max: i64) -> Option<i64> {
    number(value)
        .filter(|n| n.fract() == 0.0 && *n >= min as f64 && *n <= max as f64)
        .map(|n| n as i64)
}

/// Starts a poll of `duration` seconds (15 s to 30 min); `points`, the points of the channel for each extra vote.
pub async fn create_poll(channel_id: &str, body: &Value) -> anyhow::Result<()> {
    let duration = integer_between(&body["duration"], 15, 1800)
        .ok_or_else(|| user_error(400, tr!("desktop.twitch.thePollMustLastBetween15Seconds")))?;
    let points = number(&body["points"]).unwrap_or(0.0).max(0.0) as i64;
    let mut poll = json!({
        "broadcaster_id": channel_id,
        "title": poll_title(&body["title"], 60)?,
        "choices": poll_options(&body["choices"], 2, 5, |min, max| tr!("desktop.poll.options", min = min, max = max))?,
        "duration": duration,
    });
    if points > 0 {
        poll["channel_points_voting_enabled"] = json!(true);
        poll["channel_points_per_vote"] = json!(points.min(1_000_000));
    }
    request(Method::POST, "/polls", &[], Some(poll)).await?;
    Ok(())
}

/// Ends the poll: TERMINATED shows the result in the chat; ARCHIVED, doesn't.
pub async fn end_poll(channel_id: &str, id: &str, status: &Value) -> anyhow::Result<()> {
    let Some(status) = status
        .as_str()
        .filter(|status| ["TERMINATED", "ARCHIVED"].contains(status))
    else {
        return Err(user_error(
            400,
            tr!("desktop.twitch.thatPollActionDoesntExist"),
        ));
    };
    request(
        Method::PATCH,
        "/polls",
        &[],
        Some(json!({ "broadcaster_id": channel_id, "id": id, "status": status })),
    )
    .await?;
    Ok(())
}

/// Starts a prediction with the bets open `window` seconds (30 s to 30 min).
pub async fn create_prediction(channel_id: &str, body: &Value) -> anyhow::Result<()> {
    let window = integer_between(&body["window"], 30, 1800)
        .ok_or_else(|| user_error(400, tr!("desktop.twitch.bettingMustBeOpenBetween30Seconds")))?;
    request(
        Method::POST,
        "/predictions",
        &[],
        Some(json!({
            "broadcaster_id": channel_id,
            "title": poll_title(&body["title"], 45)?,
            "outcomes": poll_options(&body["outcomes"], 2, 10, |min, max| tr!("desktop.prediction.options", min = min, max = max))?,
            "prediction_window": window,
        })),
    )
    .await?;
    Ok(())
}

/// LOCKED closes the bets; RESOLVED gives the points to `winner`; CANCELED gives them back.
pub async fn update_prediction(
    channel_id: &str,
    id: &str,
    status: &Value,
    winner: &Value,
) -> anyhow::Result<()> {
    let Some(status) = status
        .as_str()
        .filter(|status| ["LOCKED", "RESOLVED", "CANCELED"].contains(status))
    else {
        return Err(user_error(
            400,
            tr!("desktop.twitch.thatPredictionActionDoesntExist"),
        ));
    };
    let winner = winner.as_str().filter(|winner| !winner.is_empty());
    if status == "RESOLVED" && winner.is_none() {
        return Err(user_error(
            400,
            tr!("desktop.twitch.chooseTheWinningOutcome"),
        ));
    }
    request(
        Method::PATCH,
        "/predictions",
        &[],
        Some(json!({
            "broadcaster_id": channel_id,
            "id": id,
            "status": status,
            "winning_outcome_id": if status == "RESOLVED" { winner } else { None },
        })),
    )
    .await?;
    Ok(())
}

/// The pending unban requests of the channel.
pub async fn get_unban_requests(channel_id: &str) -> anyhow::Result<Vec<Value>> {
    let mut query = moderator(channel_id).await?;
    query.push(("status", "pending".into()));
    query.push(("first", "100".into()));
    let page = get("/moderation/unban_requests", &query).await?;
    Ok(page
        .data
        .iter()
        .map(|item| {
            json!({
                "id": text(&item["id"]),
                "userId": text(&item["user_id"]),
                "userLogin": text(&item["user_login"]),
                "userName": text(&item["user_name"]),
                "text": text(&item["text"]),
                "createdAt": item["created_at"].as_str(),
            })
        })
        .collect())
}

/// The ids of a list of users of the own channel (its moderators or its VIPs). Empty if it can't be known: the list of who
/// is in the chat is still worth it.
async fn members(path: &str, channel_id: &str) -> HashSet<String> {
    let mut ids = HashSet::new();
    let mut after: Option<String> = None;
    for _ in 0..10 {
        let mut query = vec![
            ("broadcaster_id", channel_id.to_string()),
            ("first", "100".to_string()),
        ];
        if let Some(cursor) = &after {
            query.push(("after", cursor.clone()));
        }
        match get(path, &query).await {
            Ok(page) => {
                ids.extend(page.data.iter().map(|user| text(&user["user_id"])));
                after = page.cursor;
            }
            Err(e) => {
                tracing::warn!("[Viewers] {path}: {e:#}");
                break;
            }
        }
        if after.is_none() {
            break;
        }
    }
    ids
}

/// Who is in the chat of the channel, also without writing, and what they are in it, or `needsReconnect` without the
/// permission. Twitch only says who moderates and who is VIP to the owner of the channel: in the others, only the account
/// is known to moderate.
pub async fn get_chatters(channel_id: &str) -> anyhow::Result<Value> {
    if !get_scopes()
        .await?
        .iter()
        .any(|scope| scope == "moderator:read:chatters")
    {
        return Ok(json!({ "needsReconnect": true }));
    }
    let account = accounts::account_id(TWITCH).await?;
    let (users, (moderators, vips)) = tokio::join!(load_chatters(channel_id), async {
        if account == channel_id {
            tokio::join!(
                members("/moderation/moderators", channel_id),
                members("/channels/vips", channel_id)
            )
        } else {
            (HashSet::from([account.clone()]), HashSet::new())
        }
    });
    let mut users = users?;
    for user in &mut users {
        let id = user["id"].as_str().unwrap_or_default();
        let role = if id == channel_id {
            "broadcaster"
        } else if moderators.contains(id) {
            "moderator"
        } else if vips.contains(id) {
            "vip"
        } else {
            continue;
        };
        user["role"] = json!(role);
    }
    Ok(json!({ "users": users }))
}

async fn load_chatters(channel_id: &str) -> anyhow::Result<Vec<Value>> {
    let base = moderator(channel_id).await?;
    let mut users = Vec::new();
    let mut after: Option<String> = None;
    // At most 5000: nobody reads a longer list
    for _ in 0..5 {
        let mut query = base.clone();
        query.push(("first", "1000".into()));
        if let Some(cursor) = &after {
            query.push(("after", cursor.clone()));
        }
        let page = get("/chat/chatters", &query).await?;
        users.extend(page.data.iter().map(|user| {
            json!({
                "id": text(&user["user_id"]),
                "username": text(&user["user_login"]),
                "displayName": text(&user["user_name"]),
            })
        }));
        after = page.cursor;
        if after.is_none() {
            break;
        }
    }
    Ok(users)
}

/// Accepts (unbans the user) or rejects an unban request, with an optional answer.
pub async fn resolve_unban_request(
    channel_id: &str,
    id: &str,
    approve: bool,
    resolution: Option<&str>,
) -> anyhow::Result<()> {
    let mut query = moderator(channel_id).await?;
    query.push(("unban_request_id", id.to_string()));
    query.push(("status", if approve { "approved" } else { "denied" }.into()));
    if let Some(resolution) = resolution.map(str::trim).filter(|text| !text.is_empty()) {
        query.push(("resolution_text", resolution.to_string()));
    }
    request(Method::PATCH, "/moderation/unban_requests", &query, None).await?;
    Ok(())
}

/// The blocked terms of the channel (up to 1000).
pub async fn get_blocked_terms(channel_id: &str) -> anyhow::Result<Vec<Value>> {
    let base = moderator(channel_id).await?;
    let mut terms = Vec::new();
    let mut after: Option<String> = None;
    for _ in 0..10 {
        let mut query = base.clone();
        query.push(("first", "100".into()));
        if let Some(cursor) = &after {
            query.push(("after", cursor.clone()));
        }
        let page = get("/moderation/blocked_terms", &query).await?;
        terms.extend(page.data.iter().map(|term| {
            json!({
                "id": text(&term["id"]),
                "text": text(&term["text"]),
                "createdAt": term["created_at"].as_str(),
                "expiresAt": term["expires_at"].as_str(),
            })
        }));
        after = page.cursor;
        if after.is_none() {
            break;
        }
    }
    Ok(terms)
}

/// Blocks a term in the chat (from 2 to 500 characters; * is a wildcard).
pub async fn add_blocked_term(channel_id: &str, term: &str) -> anyhow::Result<()> {
    let length = term.chars().count();
    if !(2..=500).contains(&length) {
        return Err(user_error(
            400,
            tr!("desktop.twitch.theTermMustHaveBetween2And"),
        ));
    }
    request(
        Method::POST,
        "/moderation/blocked_terms",
        &moderator(channel_id).await?,
        Some(json!({ "text": term })),
    )
    .await?;
    Ok(())
}

pub async fn remove_blocked_term(channel_id: &str, id: &str) -> anyhow::Result<()> {
    let mut query = moderator(channel_id).await?;
    query.push(("id", id.to_string()));
    request(Method::DELETE, "/moderation/blocked_terms", &query, None).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_of_twitch() {
        assert_eq!(parse_millis("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(
            parse_millis("2024-03-01T12:30:15.5Z"),
            Some(1_709_296_215_500)
        );
        assert_eq!(parse_millis("no es una fecha"), None);
    }

    #[test]
    fn chat_modes() {
        let modes = read_modes(&json!({ "slow": 30, "followers": null, "emotes": true })).unwrap();
        assert_eq!(modes.slow, Some(Some(30)));
        assert_eq!(modes.followers, Some(None));
        assert_eq!(modes.emotes, Some(true));
        assert!(modes.subscribers.is_none());
        assert!(read_modes(&json!({ "slow": 1 })).is_err());
        assert!(read_modes(&json!({ "unique": "sí" })).is_err());
        assert!(read_modes(&json!({})).unwrap().is_empty());
    }

    #[test]
    fn pin_durations() {
        assert_eq!(pin_duration(None).unwrap(), None);
        assert_eq!(pin_duration(Some(&json!(60))).unwrap(), Some(60));
        assert!(pin_duration(Some(&json!(10))).is_err());
    }
}
