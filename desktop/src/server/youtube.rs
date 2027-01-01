//! YouTube (Data API) with the account connected: the chat of its live, sending and deleting messages and the title
//! (src/.server/youtube.ts of the web).

use crate::i18n::tr;
use reqwest::Method;
use serde_json::{Value, json};

use super::platform::{self, with_query};
use super::{YOUTUBE, user_error};

const YOUTUBE_API: &str = "https://www.googleapis.com/youtube/v3";

/// The limit of characters of the title on YouTube.
pub const MAX_YOUTUBE_TITLE: usize = 100;

async fn request(
    method: Method,
    path: &str,
    query: &[(&str, String)],
    body: Option<Value>,
) -> anyhow::Result<Value> {
    let url = with_query(&format!("{YOUTUBE_API}{path}"), query);
    let answer = platform::send(YOUTUBE, method, &url, body.as_ref()).await?;
    if answer.ok() {
        return Ok(answer.body);
    }
    let error = &answer.body["error"];
    match error["errors"][0]["reason"].as_str() {
        Some("quotaExceeded" | "dailyLimitExceeded") => {
            return Err(user_error(
                429,
                tr!("moderation.desktop.youtube.theDailyYoutubeApiQuotaHasRun"),
            ));
        }
        Some("liveChatEnded" | "liveChatNotFound" | "liveChatDisabled") => {
            return Err(user_error(
                410,
                tr!("moderation.desktop.youtube.theChatOfThisYoutubeStreamIs"),
            ));
        }
        Some("insufficientPermissions") => {
            return Err(user_error(
                403,
                tr!("moderation.desktop.youtube.youtubeRejectedTheActionTheAccountMust2"),
            ));
        }
        _ => {}
    }
    Err(match answer.status {
        404 => user_error(404, "YouTube no ha encontrado lo que se ha pedido."),
        401 => user_error(
            409,
            tr!("moderation.desktop.youtube.theConnectionWithYoutubeIsNotValid"),
        ),
        403 => user_error(
            403,
            tr!("moderation.desktop.youtube.youtubeRejectedTheActionTheAccountMust"),
        ),
        status => user_error(
            502,
            tr!(
                "moderation.desktop.youtube.youtubeError",
                status = status,
                message = error["message"]
                    .as_str()
                    .unwrap_or(tr!("moderation.desktop.kick.noDetails"))
            ),
        ),
    })
}

/// The chat of the live the account has active. None if it isn't live.
pub async fn get_live_chat_id() -> anyhow::Result<Option<String>> {
    let result = request(
        Method::GET,
        "/liveBroadcasts",
        &[
            ("part", "snippet".into()),
            ("broadcastStatus", "active".into()),
            ("broadcastType", "all".into()),
        ],
        None,
    )
    .await?;
    Ok(result["items"]
        .as_array()
        .into_iter()
        .flatten()
        .find_map(|item| item["snippet"]["liveChatId"].as_str())
        .filter(|id| !id.is_empty())
        .map(String::from))
}

pub async fn get_messages(live_chat_id: &str, page_token: Option<&str>) -> anyhow::Result<Value> {
    let result = request(
        Method::GET,
        "/liveChat/messages",
        &[
            ("part", "id,snippet,authorDetails".into()),
            ("liveChatId", live_chat_id.to_string()),
            ("maxResults", "500".into()),
            ("pageToken", page_token.unwrap_or_default().to_string()),
        ],
        None,
    )
    .await?;
    Ok(json!({
        "items": result["items"].as_array().cloned().unwrap_or_default(),
        "nextPageToken": result["nextPageToken"].as_str(),
        "pollingIntervalMs": result["pollingIntervalMillis"].as_i64().unwrap_or(0),
        "ended": result["offlineAt"].as_str().is_some_and(|date| !date.is_empty()),
    }))
}

pub async fn delete_message(message_id: &str) -> anyhow::Result<()> {
    request(
        Method::DELETE,
        "/liveChat/messages",
        &[("id", message_id.to_string())],
        None,
    )
    .await?;
    Ok(())
}

pub async fn send_message(live_chat_id: &str, text: &str) -> anyhow::Result<()> {
    if text.chars().count() > 200 {
        return Err(user_error(
            400,
            tr!("desktop.youtube.youtubeDoesntAllowMessagesLongerThan200"),
        ));
    }
    request(
        Method::POST,
        "/liveChat/messages",
        &[("part", "snippet".into())],
        Some(json!({
            "snippet": {
                "liveChatId": live_chat_id,
                "type": "textMessageEvent",
                "textMessageDetails": { "messageText": text },
            }
        })),
    )
    .await?;
    Ok(())
}

/// The viewers of a video on air (null if they are hidden), or None if it has ended. YouTube gives the number as a text.
fn read_viewers(videos: &Value) -> Option<Option<i64>> {
    let details = videos.pointer("/items/0/liveStreamingDetails")?;
    if details.get("actualEndTime").is_some() {
        return None;
    }
    Some(
        details["concurrentViewers"]
            .as_str()
            .and_then(|count| count.parse().ok()),
    )
}

/// How many are watching the live of the account, or None if it isn't live. Each request spends a unit of the quota.
pub async fn get_viewers() -> anyhow::Result<Option<Option<i64>>> {
    let broadcasts = request(
        Method::GET,
        "/liveBroadcasts",
        &[
            ("part", "id".into()),
            ("broadcastStatus", "active".into()),
            ("broadcastType", "all".into()),
            ("maxResults", "1".into()),
        ],
        None,
    )
    .await?;
    let Some(id) = broadcasts["items"][0]["id"].as_str() else {
        return Ok(None);
    };
    let videos = request(
        Method::GET,
        "/videos",
        &[("part", "liveStreamingDetails".into()), ("id", id.into())],
        None,
    )
    .await?;
    Ok(read_viewers(&videos))
}

/// The live on air or, if there is none, the next scheduled one.
async fn current_broadcast() -> anyhow::Result<Option<Value>> {
    for status in ["active", "upcoming"] {
        let result = request(
            Method::GET,
            "/liveBroadcasts",
            &[
                ("part", "snippet".into()),
                ("broadcastStatus", status.into()),
                ("broadcastType", "all".into()),
                ("maxResults", "1".into()),
            ],
            None,
        )
        .await?;
        if let Some(broadcast) = result["items"].as_array().and_then(|items| items.first()) {
            return Ok(Some(broadcast.clone()));
        }
    }
    Ok(None)
}

/// The title of the live on air (or of the next one), and if there is one.
pub async fn get_stream_info() -> anyhow::Result<Value> {
    let broadcast = current_broadcast().await?;
    Ok(json!({
        "title": broadcast.as_ref().and_then(|b| b["snippet"]["title"].as_str()).unwrap_or_default(),
        "live": broadcast.is_some(),
    }))
}

pub async fn update_title(title: &str) -> anyhow::Result<()> {
    if title.chars().count() > MAX_YOUTUBE_TITLE {
        return Err(user_error(
            400,
            tr!(
                "moderation.desktop.youtube.theYoutubeTitleCantBeLongerThan",
                max = MAX_YOUTUBE_TITLE
            ),
        ));
    }
    let Some(broadcast) = current_broadcast().await? else {
        return Err(user_error(
            409,
            tr!("desktop.youtube.thereIsNoYoutubeStreamLiveOr"),
        ));
    };
    // YouTube empties the fields that don't go in the change: the rest goes as it was.
    let snippet = &broadcast["snippet"];
    request(
        Method::PUT,
        "/liveBroadcasts",
        &[("part", "snippet".into())],
        Some(json!({
            "id": broadcast["id"],
            "snippet": {
                "title": title,
                "description": snippet["description"],
                "scheduledStartTime": snippet["scheduledStartTime"],
                "scheduledEndTime": snippet["scheduledEndTime"],
            },
        })),
    )
    .await?;
    Ok(())
}
