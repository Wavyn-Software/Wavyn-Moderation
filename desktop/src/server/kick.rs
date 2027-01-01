//! Kick with the account connected (its public API) and the API of its web for what the official one doesn't give:
//! searching channels, knowing who moderates, the data of a viewer (src/.server/kick.ts of the web). From the PC of the
//! moderator, the API of the web answers better than from a server.

use crate::i18n::tr;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use percent_encoding::{NON_ALPHANUMERIC, utf8_percent_encode};
use reqwest::Method;
use serde_json::{Map, Value, json};

use super::platform;
use super::{BACKEND, KICK, accounts, http, user_error};

const KICK_API: &str = "https://api.kick.com/public/v1";

/// The search of categories, in the version 2 of the API (the one of /public/v1 is deprecated).
const CATEGORIES_URL: &str = "https://api.kick.com/public/v2/categories";

/// Kick searches the categories from 3 letters.
const MIN_CATEGORY_SEARCH: usize = 3;

/// The shortest and the longest ad break of Kick, in seconds.
pub const AD_BREAK_SECONDS: (i64, i64) = (7, 90);

/// The API of the web of Kick. It isn't documented: only for what the official one doesn't give.
const KICK_SITE_API: &str = "https://kick.com/api";
/// The emotes of a channel, in the web too.
const KICK_SITE_EMOTES: &str = "https://kick.com/emotes";
const KICK_EMOTE_IMAGES: &str = "https://files.kick.com/emotes";

/// The limit of characters of the title on Kick.
pub const MAX_KICK_TITLE: usize = 100;

/// The shortest text the searches accept.
pub const MIN_CHANNEL_SEARCH: usize = 2;

/// The search of the web of Kick doesn't accept shorter texts.
const MIN_SITE_SEARCH: usize = 3;

/// Where the rewards are managed on Kick.
pub const DASHBOARD_URL: &str = "https://dashboard.kick.com";

fn encode(text: &str) -> String {
    utf8_percent_encode(text, NON_ALPHANUMERIC).to_string()
}

fn text(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        Value::Number(number) => number.to_string(),
        _ => String::new(),
    }
}

fn non_empty(value: &Value) -> Option<String> {
    value
        .as_str()
        .filter(|text| !text.is_empty())
        .map(String::from)
}

async fn site_request(path: &str) -> anyhow::Result<Value> {
    site_get(&format!("{KICK_SITE_API}{path}")).await
}

async fn site_get(url: &str) -> anyhow::Result<Value> {
    let response = http()
        .get(url)
        .header("Accept", "application/json")
        .timeout(Duration::from_secs(10))
        .send()
        .await?;
    if !response.status().is_success() {
        anyhow::bail!(tr!(
            "moderation.desktop.kick.answer",
            status = response.status().as_u16()
        ));
    }
    Ok(response.json().await?)
}

/// A request to the official API. `path` goes after /public/v1, or is a whole address.
async fn request(method: Method, path: &str, body: Option<Value>) -> anyhow::Result<Value> {
    let url = if path.starts_with("https://") {
        path.to_string()
    } else {
        format!("{KICK_API}{path}")
    };
    let answer = platform::send(KICK, method, &url, body.as_ref()).await?;
    if !answer.ok() {
        let details = answer.body["message"].as_str().unwrap_or_default();
        return Err(match answer.status {
            401 => user_error(
                409,
                tr!("moderation.desktop.kick.yourKickAccountIsMissingPermissionsReconnect"),
            ),
            403 => user_error(
                403,
                tr!(
                    "moderation.desktop.kick.kickDeniedTheActionCheckThatYou",
                    details = details
                )
                .trim()
                .to_string(),
            ),
            status => user_error(
                if status == 429 { 429 } else { 502 },
                tr!(
                    "moderation.desktop.kick.kickError2",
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
    Ok(answer.body["data"].clone())
}

fn list(value: Value) -> Vec<Value> {
    match value {
        Value::Array(items) => items,
        _ => Vec::new(),
    }
}

/// The name of a channel in a text: its name, @name or its address (kick.com/<name>).
fn slug_of(value: &str) -> Option<String> {
    let mut rest = value.trim();
    for prefix in ["https://", "http://"] {
        if rest.len() >= prefix.len() && rest[..prefix.len()].eq_ignore_ascii_case(prefix) {
            rest = &rest[prefix.len()..];
        }
    }
    if rest.len() >= 4 && rest[..4].eq_ignore_ascii_case("www.") {
        rest = &rest[4..];
    }
    if rest.len() >= 9 && rest[..9].eq_ignore_ascii_case("kick.com/") {
        rest = &rest[9..];
    }
    let rest = rest.strip_prefix('@').unwrap_or(rest);
    let slug = rest
        .split(['/', '?', '#'])
        .next()
        .unwrap_or_default()
        .to_lowercase();
    let valid = (1..=25).contains(&slug.len())
        && slug
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
    valid.then_some(slug)
}

/// Finds a channel by its name or its address (kick.com/<name>).
pub async fn find_channel(value: &str) -> anyhow::Result<Option<Value>> {
    let Some(slug) = slug_of(value) else {
        return Ok(None);
    };
    let channels = list(
        request(
            Method::GET,
            &format!("/channels?slug={}", encode(&slug)),
            None,
        )
        .await?,
    );
    let Some(channel) = channels.first() else {
        return Ok(None);
    };
    let id = text(&channel["broadcaster_user_id"]);
    let login = text(&channel["slug"]);
    // Only to show it: without these data, the channel is still valid.
    let users = request(Method::GET, &format!("/users?id={id}"), None)
        .await
        .map(list)
        .unwrap_or_default();
    let user = users.iter().find(|user| text(&user["user_id"]) == id);
    Ok(Some(json!({
        "id": id,
        "login": login,
        "name": user.and_then(|user| non_empty(&user["name"])).unwrap_or_else(|| login.clone()),
        "avatarUrl": user.and_then(|user| non_empty(&user["profile_picture"])),
    })))
}

/// The ones of those channels that are live.
pub async fn get_streams(channels: &[Value]) -> anyhow::Result<Vec<Value>> {
    let mut ids: Vec<String> = Vec::new();
    for channel in channels {
        let id = text(&channel["id"]);
        if !ids.contains(&id) {
            ids.push(id);
        }
    }
    let mut found = Vec::new();
    // Kick accepts 50 a request.
    for chunk in ids.chunks(50) {
        let query: Vec<String> = chunk
            .iter()
            .map(|id| format!("broadcaster_user_id={}", encode(id)))
            .collect();
        let path = format!("/channels?{}", query.join("&"));
        found.extend(list(request(Method::GET, &path, None).await?));
    }
    Ok(found
        .iter()
        .filter_map(|item| {
            let id = text(&item["broadcaster_user_id"]);
            let channel = channels.iter().find(|channel| text(&channel["id"]) == id)?;
            let stream = &item["stream"];
            if stream["is_live"].as_bool() != Some(true) {
                return None;
            }
            let mut channel = channel.clone();
            channel["login"] = json!(text(&item["slug"]));
            Some(json!({
                "channel": channel,
                "title": text(&item["stream_title"]),
                "category": non_empty(&item["category"]["name"]),
                "viewers": stream["viewer_count"].as_i64().unwrap_or(0),
                "startedAt": text(&stream["start_time"]),
                "thumbnailUrl": non_empty(&stream["thumbnail"]),
            }))
        })
        .collect())
}

async fn search_site(query: &str) -> anyhow::Result<Vec<Value>> {
    if query.chars().count() < MIN_SITE_SEARCH {
        return Ok(Vec::new());
    }
    let data = site_request(&format!("/search?searched_word={}", encode(query))).await?;
    Ok(data["channels"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|channel| channel["is_banned"].as_bool() != Some(true))
        .map(|channel| {
            let login = text(&channel["slug"]);
            json!({
                "id": text(&channel["user_id"]),
                "name": non_empty(&channel["user"]["username"]).unwrap_or_else(|| login.clone()),
                "login": login,
                "avatarUrl": non_empty(&channel["user"]["profilePic"]),
                "followers": channel["followersCount"].as_i64().unwrap_or(0),
                "live": channel["isLive"].as_bool() == Some(true),
            })
        })
        .collect())
}

/// The channels suggested while writing: first the one of that exact name (official API) and then the ones the search
/// of the web of Kick finds. If that search doesn't answer, only the exact name is left.
pub async fn search_channels(value: &str) -> anyhow::Result<Vec<Value>> {
    let query: String = value.trim().to_lowercase().chars().take(50).collect();
    if query.chars().count() < MIN_CHANNEL_SEARCH {
        return Ok(Vec::new());
    }
    let (exact, found) = tokio::join!(find_channel(&query), search_site(&query));
    let others = match found {
        Ok(others) => others,
        Err(e) => {
            tracing::warn!("[Kick] El buscador no responde, se busca solo el nombre exacto: {e}");
            Vec::new()
        }
    };
    let channel = match exact {
        Ok(channel) => channel,
        Err(e) if others.is_empty() => return Err(e),
        Err(_) => None,
    };
    let Some(channel) = channel else {
        return Ok(others);
    };
    // The followers and the live state only come from the search.
    let mut first = others
        .iter()
        .find(|other| other["id"] == channel["id"])
        .cloned()
        .unwrap_or_else(|| json!({}));
    if let (Some(first), Some(channel)) = (first.as_object_mut(), channel.as_object()) {
        for (key, value) in channel {
            first.insert(key.clone(), value.clone());
        }
    }
    let mut result = vec![first];
    result.extend(
        others
            .into_iter()
            .filter(|other| other["id"] != channel["id"]),
    );
    Ok(result)
}

/// The emotes that can be written in a channel. From the web of Kick: its API doesn't give them.
pub async fn get_emotes(channel: &str) -> anyhow::Result<Value> {
    let Some(slug) = slug_of(channel) else {
        return Ok(json!({ "channel": [], "global": [] }));
    };
    let url = format!("{KICK_SITE_EMOTES}/{}", encode(&slug));
    Ok(parse_emotes(&site_get(&url).await?))
}

/// The groups of the web: the one of the channel has its number, and the ones for everyone (Global, Emojis) a name.
fn parse_emotes(groups: &Value) -> Value {
    let list = |of_channel: bool| -> Vec<Value> {
        groups
            .as_array()
            .into_iter()
            .flatten()
            .filter(|group| group["id"].is_number() == of_channel)
            .filter_map(|group| group["emotes"].as_array())
            .flatten()
            .filter_map(|emote| {
                let id = emote["id"].as_u64()?;
                Some(json!({
                    "id": id.to_string(),
                    "name": emote["name"].as_str()?,
                    "imageUrl": format!("{KICK_EMOTE_IMAGES}/{id}/fullsize"),
                    "subscribersOnly": emote["subscribers_only"] == true,
                }))
            })
            .collect()
    };
    json!({ "channel": list(true), "global": list(false) })
}

async fn member(channel: &str, username: &str) -> anyhow::Result<Value> {
    site_request(&format!(
        "/v2/channels/{}/users/{}",
        encode(channel),
        encode(username)
    ))
    .await
}

/// Who moderates each channel, by its name and the id of the user: it is asked every few minutes, not every time.
static MODERATES: Mutex<Vec<(String, Instant)>> = Mutex::new(Vec::new());

/// If that user (`{ id, username }`) moderates the channel; not if it can't be known.
pub async fn user_moderates(login: &str, user: &Value) -> bool {
    let key = format!("{login}:{}", text(&user["id"]));
    {
        let mut known = MODERATES.lock().unwrap();
        known.retain(|(_, at)| at.elapsed() < Duration::from_secs(5 * 60));
        if known.iter().any(|(id, _)| *id == key) {
            return true;
        }
    }
    let moderates = member(login, &text(&user["username"]))
        .await
        .is_ok_and(|found| {
            found["is_moderator"] == true && text(&found["id"]) == text(&user["id"])
        });
    if moderates {
        MODERATES.lock().unwrap().push((key, Instant::now()));
    }
    moderates
}

/// If the account moderates the channel. The official API doesn't say it, so the one of the web of Kick is asked (public,
/// without the token). If it doesn't answer well, it is an error: not the same as not being a moderator.
pub async fn is_moderator(login: &str) -> anyhow::Result<bool> {
    // Without `id`, the data of the account itself, with its current name.
    let account = list(request(Method::GET, "/users", None).await?)
        .into_iter()
        .next();
    let checked: anyhow::Result<bool> = async {
        let account = account.ok_or_else(|| {
            anyhow::anyhow!(tr!("moderation.desktop.kick.kickDidntReturnTheAccount"))
        })?;
        let found = member(login, &text(&account["name"])).await?;
        let Some(moderator) = found["is_moderator"].as_bool() else {
            anyhow::bail!(tr!("moderation.desktop.kick.unexpectedAnswer"));
        };
        if text(&found["id"]) != text(&account["user_id"]) {
            anyhow::bail!(tr!("moderation.desktop.kick.unexpectedAnswer"));
        }
        Ok(moderator || found["is_channel_owner"].as_bool() == Some(true))
    }
    .await;
    checked.map_err(|e| {
        tracing::error!("[Kick] No se pudo comprobar si la cuenta modera {login}: {e}");
        user_error(
            502,
            tr!("moderation.desktop.kick.couldntCheckOnKickWhetherYouAre"),
        )
    })
}

/// Milliseconds of a date of the web of Kick.
fn parse_date(value: &str) -> Option<i64> {
    super::twitch::parse_millis(value)
}

/// The data of a user in the channel. The official API doesn't give them: they are the ones of the web of Kick, not
/// documented, so any can be missing.
pub async fn get_viewer(channel: &str, username: &str) -> anyhow::Result<Value> {
    let found = member(channel, username).await?;
    let mut info = json!({
        "avatarUrl": non_empty(&found["profile_pic"]),
        "subscribedMonths": found["subscribed_for"].as_i64().filter(|months| *months > 0),
    });
    // Left out when it isn't known; null when they don't follow it.
    match found.get("following_since") {
        Some(Value::Null) => info["followedAt"] = Value::Null,
        Some(value) => {
            if let Some(date) = value.as_str().and_then(parse_date) {
                info["followedAt"] = json!(date);
            }
        }
        None => {}
    }
    Ok(info)
}

pub async fn delete_message(message_id: &str) -> anyhow::Result<()> {
    request(
        Method::DELETE,
        &format!("/chat/{}", encode(message_id)),
        None,
    )
    .await?;
    Ok(())
}

fn number(id: &str) -> Value {
    id.parse::<i64>().map(Value::from).unwrap_or(Value::Null)
}

/// Kick counts in minutes, from 1 to 7 days: what goes out is adjusted, less than a minute is one.
pub fn kick_minutes(seconds: i64) -> i64 {
    ((seconds + 59) / 60).clamp(1, 10_080)
}

/// Without `duration` (seconds), it is a permanent ban.
pub async fn ban_user(
    channel_id: &str,
    target_id: &str,
    duration: Option<i64>,
    reason: Option<&str>,
) -> anyhow::Result<()> {
    request(
        Method::POST,
        "/moderation/bans",
        Some(json!({
            "broadcaster_user_id": number(channel_id),
            "user_id": number(target_id),
            "duration": duration.map(kick_minutes),
            "reason": reason.map(|reason| reason.chars().take(100).collect::<String>()),
        })),
    )
    .await?;
    Ok(())
}

pub async fn send_message(
    channel_id: &str,
    content: &str,
    reply_to: Option<&str>,
) -> anyhow::Result<()> {
    let result = request(
        Method::POST,
        "/chat",
        Some(json!({
            "type": "user",
            "broadcaster_user_id": number(channel_id),
            "content": content,
            "reply_to_message_id": reply_to,
        })),
    )
    .await?;
    if result["is_sent"].as_bool() == Some(false) {
        return Err(user_error(422, tr!("desktop.kick.kickDidntSendTheMessage")));
    }
    Ok(())
}

/// Activates the chat of the channel in the backend (Kick only delivers it by webhook): the channel of Redis where it is
/// published and until when.
pub async fn open_chat(channel_id: &str) -> anyhow::Result<Value> {
    let credentials = accounts::credentials(KICK, None).await?;
    let result: anyhow::Result<Value> = async {
        let response = http()
            .post(format!("{}/wavyn-moderation/kick/chat", *BACKEND))
            .bearer_auth(&credentials.access_token)
            .json(&json!({ "broadcasterUserId": number(channel_id) }))
            .timeout(Duration::from_secs(15))
            .send()
            .await?;
        if !response.status().is_success() {
            anyhow::bail!(tr!(
                "moderation.desktop.kick.theBackendDidntTurnOnTheKick",
                status = response.status().as_u16()
            ));
        }
        Ok(response.json().await?)
    }
    .await;
    result.map_err(|e| {
        tracing::error!("[Kick] No se pudo abrir el chat de {channel_id}: {e}");
        user_error(
            502,
            tr!("moderation.desktop.kick.theKickChatCantBeReceivedRight"),
        )
    })
}

/// Removes the ban or the timeout of a user.
pub async fn unban_user(channel_id: &str, target_id: &str) -> anyhow::Result<()> {
    request(
        Method::DELETE,
        "/moderation/bans",
        Some(json!({ "broadcaster_user_id": number(channel_id), "user_id": number(target_id) })),
    )
    .await?;
    Ok(())
}

/// The id of a user by their name (web of Kick, not documented), or None if it isn't found.
pub async fn get_user_id_by_name(channel: &str, username: &str) -> Option<String> {
    let found = member(channel, username).await.ok()?;
    let id = text(&found["id"]);
    (!id.is_empty() && id != "0").then_some(id)
}

/// The loose chat of the channel: there is done what the API of Kick doesn't let (chat modes, pinning, clearing).
pub fn popout_chat_url(login: &str) -> String {
    format!("https://kick.com/popout/{}/chat", encode(login))
}

/// The page of the channel: its moderators change the title and the category there.
pub fn channel_url(login: &str) -> String {
    format!("https://kick.com/{}", encode(login))
}

/// The title and the category of the channel.
pub async fn get_stream_info(channel_id: &str) -> anyhow::Result<Value> {
    let channels = list(
        request(
            Method::GET,
            &format!("/channels?broadcaster_user_id={}", encode(channel_id)),
            None,
        )
        .await?,
    );
    let channel = channels.first().cloned().unwrap_or(Value::Null);
    let category = &channel["category"];
    let category_id = text(&category["id"]);
    let tags = [&channel["custom_tags"], &channel["tags"]]
        .into_iter()
        .find(|tags| tags.is_array())
        .cloned()
        .unwrap_or(Value::Null);
    Ok(json!({
        "title": text(&channel["stream_title"]),
        "category": if category_id.is_empty() || category_id == "0" { Value::Null } else { json!({ "id": category_id, "name": text(&category["name"]) }) },
        // Kick doesn't always say which ones it has.
        "tags": tags,
    }))
}

/// The API only lets change them in the channel of the account itself (channel:write permission).
pub async fn update_stream_info(
    channel_id: &str,
    changes: &super::twitch::StreamChanges,
) -> anyhow::Result<()> {
    if channel_id != accounts::account_id(KICK).await? {
        return Err(user_error(
            403,
            tr!("moderation.desktop.kick.kickOnlyLetsYouChangeTheTitle"),
        ));
    }
    if let Some(title) = &changes.title
        && title.chars().count() > MAX_KICK_TITLE
    {
        return Err(user_error(
            400,
            tr!(
                "moderation.desktop.kick.theKickTitleCantBeLongerThan",
                max = MAX_KICK_TITLE
            ),
        ));
    }
    let mut body = Map::new();
    if let Some(title) = &changes.title {
        body.insert("stream_title".into(), json!(title));
    }
    if let Some(category) = &changes.category_id {
        body.insert("category_id".into(), number(category));
    }
    if let Some(tags) = &changes.tags {
        body.insert("custom_tags".into(), json!(tags));
    }
    request(Method::PATCH, "/channels", Some(Value::Object(body))).await?;
    Ok(())
}

pub async fn search_categories(query: &str) -> anyhow::Result<Vec<Value>> {
    let query = query.trim();
    if query.chars().count() < MIN_CATEGORY_SEARCH {
        return Ok(Vec::new());
    }
    let categories = list(
        request(
            Method::GET,
            &format!("{CATEGORIES_URL}?name={}&limit=10", encode(query)),
            None,
        )
        .await?,
    );
    Ok(categories
        .iter()
        .take(10)
        .map(|category| {
            json!({
                "id": text(&category["id"]),
                "name": text(&category["name"]),
                "image": non_empty(&category["thumbnail"]),
            })
        })
        .collect())
}

/// What Kick answers when it doesn't start the ad break, for the user.
fn ad_break_error(code: &str) -> Option<&'static str> {
    Some(match code {
        "CHANNEL_IS_NOT_LIVE" => tr!("desktop.kick.theChannelIsNotLive"),
        "CHANNEL_NOT_OPTED_IN" => {
            tr!("desktop.kick.theChannelDoesntHaveKickAdsTurned")
        }
        "ADS_BLOCKED" => tr!("desktop.kick.kickHasBlockedAdsOnThisChannel"),
        "ADS_RESTRICTED" => tr!("desktop.kick.kickDoesntAllowAdsOnThisChannel"),
        "AD_BREAK_ACTIVE" => tr!("desktop.kick.anAdBreakIsAlreadyRunning"),
        "MAX_AD_BREAKS_REACHED" => {
            tr!("desktop.kick.thereAreNoAdBreaksLeftThe")
        }
        "AUTO_ADS_ACTIVE" => {
            tr!("desktop.kick.theChannelHasAutomaticAdsKickDoesnt")
        }
        _ => return None,
    })
}

/// Starts an ad break on the channel of the account (Kick only lets its owner). Answers how many are left.
pub async fn start_ad_break(seconds: i64) -> anyhow::Result<Option<i64>> {
    let (min, max) = AD_BREAK_SECONDS;
    if !(min..=max).contains(&seconds) {
        return Err(user_error(
            400,
            tr!(
                "desktop.kick.onKickAdBreaksLastFromTo",
                min = min,
                max = max
            ),
        ));
    }
    let body = json!({
        "break_duration_seconds": seconds,
        "id": uuid::Uuid::new_v4().to_string(),
    });
    let answer = platform::send(
        KICK,
        Method::POST,
        &format!("{KICK_API}/ads/ad-break"),
        Some(&body),
    )
    .await?;
    if answer.ok() {
        return Ok(answer.body["data"]["remaining_ad_breaks"].as_i64());
    }
    if let Some(message) = answer.body["data"].as_str().and_then(ad_break_error) {
        return Err(user_error(409, message));
    }
    Err(match answer.status {
        401 | 403 => user_error(
            409,
            tr!("moderation.desktop.kick.toStartAdBreaksReconnectKickFrom"),
        ),
        status => user_error(
            502,
            tr!(
                "moderation.desktop.kick.kickError",
                status = status,
                message = answer.body["message"]
                    .as_str()
                    .unwrap_or(tr!("moderation.desktop.kick.noDetails"))
            ),
        ),
    })
}

/// The rewards of points of the channel of the account.
pub async fn get_rewards() -> anyhow::Result<Value> {
    let rewards = list(request(Method::GET, "/channels/rewards", None).await?);
    Ok(json!({
        "link": DASHBOARD_URL,
        "rewards": rewards.iter().map(|reward| json!({
            "id": text(&reward["id"]),
            "title": text(&reward["title"]),
            "description": text(&reward["description"]),
            "cost": reward["cost"].as_i64().unwrap_or(0),
            "color": text(&reward["background_color"]),
            "enabled": reward["is_enabled"].as_bool().unwrap_or(false),
            "paused": reward["is_paused"].as_bool().unwrap_or(false),
            "userInput": reward["is_user_input_required"].as_bool().unwrap_or(false),
            "skipQueue": reward["should_redemptions_skip_request_queue"].as_bool().unwrap_or(false),
        })).collect::<Vec<_>>(),
    }))
}

fn is_color(text: &str) -> bool {
    text.len() == 7 && text.starts_with('#') && text[1..].chars().all(|c| c.is_ascii_hexdigit())
}

/// The fields of Kick from the ones of Wavyn, checked. When creating, the name and the cost are required.
pub fn reward_fields(body: &Value, create: bool) -> anyhow::Result<Value> {
    let mut fields = Map::new();

    if let Some(title) = body["title"].as_str() {
        let title = title.trim();
        if title.is_empty() || title.chars().count() > 50 {
            return Err(user_error(
                400,
                tr!("desktop.kick.theNameMustHaveBetween1And"),
            ));
        }
        fields.insert("title".into(), json!(title));
    } else if create {
        return Err(user_error(400, tr!("desktop.kick.enterTheNameOfTheReward")));
    }

    match body.get("cost") {
        Some(cost) if !cost.is_null() => match cost.as_i64() {
            Some(cost) if cost >= 1 && body["cost"].as_f64() == Some(cost as f64) => {
                fields.insert("cost".into(), json!(cost));
            }
            _ => return Err(user_error(400, tr!("desktop.kick.theCostMustBeAtLeast1"))),
        },
        _ if create => {
            return Err(user_error(
                400,
                tr!("desktop.kick.enterHowManyPointsItCosts"),
            ));
        }
        _ => {}
    }

    if let Some(description) = body["description"].as_str() {
        if description.chars().count() > 200 {
            return Err(user_error(
                400,
                tr!("desktop.kick.theDescriptionCantBeLongerThan200"),
            ));
        }
        fields.insert("description".into(), json!(description.trim()));
    }

    if let Some(color) = body.get("color").filter(|color| !color.is_null()) {
        match color.as_str().filter(|color| is_color(color)) {
            Some(color) => {
                fields.insert("background_color".into(), json!(color));
            }
            None => {
                return Err(user_error(
                    400,
                    tr!("desktop.kick.theColorMustLookLike00e701"),
                ));
            }
        }
    }

    let mut flags = vec![
        ("enabled", "is_enabled"),
        ("userInput", "is_user_input_required"),
        ("skipQueue", "should_redemptions_skip_request_queue"),
    ];
    if !create {
        flags.push(("paused", "is_paused"));
    }
    for (key, kick) in flags {
        if let Some(value) = body[key].as_bool() {
            fields.insert(kick.into(), json!(value));
        }
    }

    if fields.is_empty() {
        return Err(user_error(400, tr!("desktop.api.thereIsNothingToChange")));
    }
    Ok(Value::Object(fields))
}

pub async fn create_reward(fields: Value) -> anyhow::Result<()> {
    request(Method::POST, "/channels/rewards", Some(fields)).await?;
    Ok(())
}

/// Kick only lets change or delete the rewards created by the same application.
async fn change_reward(method: Method, id: &str, fields: Option<Value>) -> anyhow::Result<()> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(user_error(400, tr!("desktop.kick.theRewardIsNotValid")));
    }
    match request(method, &format!("/channels/rewards/{id}"), fields).await {
        Err(e) if super::error_parts(&e).0 == 403 => Err(user_error(
            403,
            tr!("desktop.kick.kickOnlyLetsYouEditOrDelete"),
        )),
        result => result.map(|_| ()),
    }
}

pub async fn update_reward(id: &str, fields: Value) -> anyhow::Result<()> {
    change_reward(Method::PATCH, id, Some(fields)).await
}

pub async fn delete_reward(id: &str) -> anyhow::Result<()> {
    change_reward(Method::DELETE, id, None).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_errors_of_the_ad_breaks_are_explained() {
        assert_eq!(
            ad_break_error("AD_BREAK_ACTIVE"),
            Some("Ya hay una pausa publicitaria en marcha.")
        );
        assert_eq!(ad_break_error("OTHER"), None);
    }

    #[test]
    fn emotes_of_the_picker() {
        let emotes = parse_emotes(&json!([
            { "id": 668, "emotes": [
                { "id": 1, "name": "canalHola", "subscribers_only": true },
                { "id": null, "name": "roto" },
            ] },
            { "id": "Global", "emotes": [{ "id": 2, "name": "KEKW", "subscribers_only": false }] },
            { "id": "Emoji", "emotes": [{ "id": 3, "name": "emojiAngel" }] },
        ]));
        assert_eq!(
            emotes["channel"],
            json!([{ "id": "1", "name": "canalHola", "imageUrl": "https://files.kick.com/emotes/1/fullsize", "subscribersOnly": true }])
        );
        assert_eq!(emotes["global"].as_array().unwrap().len(), 2);
        assert_eq!(parse_emotes(&json!({}))["channel"], json!([]));
    }

    #[tokio::test]
    #[ignore = "pregunta a la web de Kick"]
    async fn emotes_of_the_web() {
        let emotes = get_emotes("xqc").await.unwrap();
        for scope in ["channel", "global"] {
            println!("{scope}: {}", emotes[scope].as_array().unwrap().len());
            assert!(!emotes[scope].as_array().unwrap().is_empty());
        }
    }

    #[test]
    fn slugs() {
        assert_eq!(
            slug_of("https://www.Kick.com/Xto_Manuel/videos").as_deref(),
            Some("xto_manuel")
        );
        assert_eq!(slug_of("@canal-1").as_deref(), Some("canal-1"));
        assert_eq!(slug_of("canal?x=1").as_deref(), Some("canal"));
        assert_eq!(slug_of("con espacio"), None);
        assert_eq!(slug_of(""), None);
    }

    #[test]
    fn minutes() {
        assert_eq!(kick_minutes(1), 1);
        assert_eq!(kick_minutes(600), 10);
        assert_eq!(kick_minutes(601), 11);
        assert_eq!(kick_minutes(9_999_999), 10_080);
    }

    #[test]
    fn rewards() {
        let created = reward_fields(
            &json!({ "title": " Hola ", "cost": 100, "color": "#00e701" }),
            true,
        )
        .unwrap();
        assert_eq!(
            created,
            json!({ "title": "Hola", "cost": 100, "background_color": "#00e701" })
        );
        assert!(reward_fields(&json!({ "title": "Hola" }), true).is_err());
        assert!(reward_fields(&json!({ "cost": 1.5 }), false).is_err());
        assert!(reward_fields(&json!({ "color": "rojo" }), false).is_err());
        assert!(reward_fields(&json!({}), false).is_err());
        assert_eq!(
            reward_fields(&json!({ "paused": true }), false).unwrap(),
            json!({ "is_paused": true })
        );
        assert!(reward_fields(&json!({ "paused": true }), true).is_err());
    }
}
