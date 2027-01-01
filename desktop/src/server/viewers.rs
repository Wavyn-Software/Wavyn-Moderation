//! The viewers of the channels of the chat in each platform. Every window asks for them each little while: here they are kept
//! for a moment. YouTube the longest, since its quota is shared by all the users of Wavyn.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use reqwest::Method;
use serde_json::{Value, json};

use super::{KICK, TWITCH, backend, kick, twitch, youtube};

const KEPT: Duration = Duration::from_secs(25);
const KEPT_YOUTUBE: Duration = Duration::from_secs(115);
const KEPT_YOUTUBE_OFFLINE: Duration = Duration::from_secs(175);

/// The last answer of each channel, by platform and id.
type Known = HashMap<(String, String), (Instant, Value)>;
static KNOWN: LazyLock<Mutex<Known>> = LazyLock::new(Default::default);

fn kept(platform: &str, live: bool) -> Duration {
    match (platform, live) {
        (TWITCH | KICK, _) => KEPT,
        (_, true) => KEPT_YOUTUBE,
        _ => KEPT_YOUTUBE_OFFLINE,
    }
}

fn answer(live: bool, viewers: Value) -> Value {
    json!({ "connected": true, "live": live, "viewers": viewers })
}

async fn ask(platform: &'static str, id: &str) -> anyhow::Result<Value> {
    let streams = match platform {
        TWITCH => twitch::get_streams(&[id.to_string()]).await?,
        KICK => kick::get_streams(&[json!({ "id": id })]).await?,
        _ => {
            return Ok(match youtube::get_viewers().await? {
                Some(viewers) => answer(true, json!(viewers)),
                None => answer(false, Value::Null),
            });
        }
    };
    Ok(match streams.first() {
        Some(stream) => answer(true, stream["viewers"].clone()),
        None => answer(false, Value::Null),
    })
}

/// How many are watching a channel; without an id, there is no channel of that platform.
pub async fn count(platform: &'static str, id: Option<&str>) -> Value {
    let Some(id) = id else {
        return json!({ "connected": false, "live": false, "viewers": null });
    };
    let key = (platform.to_string(), id.to_string());
    let known = KNOWN.lock().unwrap().get(&key).cloned();
    if let Some((at, value)) = &known
        && at.elapsed() < kept(platform, value["live"] == true)
    {
        return value.clone();
    }
    let value = ask(platform, id).await.unwrap_or_else(|e| {
        tracing::debug!("[Viewers] {platform}: {e:#}");
        // What was known, until the next time
        known.map_or_else(|| answer(false, Value::Null), |(_, value)| value)
    });
    let mut all = KNOWN.lock().unwrap();
    all.retain(|_, (at, _)| at.elapsed() < KEPT_YOUTUBE_OFFLINE);
    all.insert(key, (Instant::now(), value.clone()));
    value
}

/// Tells the server of Wavyn that the account has the channels open, and adds to `counts` who else has them. `watching`, the
/// platform whose stream is being watched here; `kick_login`, the name of the channel of Kick in its address.
pub async fn add_moderators(
    counts: &mut Value,
    channels: &[(&'static str, &str)],
    watching: Option<&str>,
    kick_login: Option<&str>,
) {
    if channels.is_empty() {
        return;
    }
    let list: Vec<Value> = channels
        .iter()
        .map(|(platform, id)| {
            json!({ "platform": platform, "channelId": id, "watching": watching == Some(platform) })
        })
        .collect();
    let body = json!({ "channels": list });
    let found = match backend::call(Method::POST, "/presence", Some(body)).await {
        Ok(found) => found,
        Err(e) => {
            tracing::debug!("[Viewers] Sin los moderadores: {e:#}");
            return;
        }
    };
    for (platform, id) in channels {
        let mut users = Vec::new();
        for user in found[platform].as_array().into_iter().flatten() {
            // The server can't know who moderates on Kick
            let trusted = *platform != KICK
                || user["id"] == *id
                || match kick_login {
                    Some(login) => kick::user_moderates(login, user).await,
                    None => false,
                };
            if trusted {
                users.push(user.clone());
            }
        }
        add_present(&mut counts[*platform], &users, id);
    }
}

/// The ones who have the channel open in Wavyn - Moderation: they are in the list, and they count, unless they also watch
/// the stream there (the platform already counts them).
fn add_present(value: &mut Value, present: &[Value], channel_id: &str) {
    if present.is_empty() {
        return;
    }
    let extra = present
        .iter()
        .filter(|user| user["watching"] != true)
        .count() as i64;
    if value["live"] == true
        && let Some(viewers) = value["viewers"].as_i64()
    {
        value["viewers"] = json!(viewers + extra);
    }
    let mods: Vec<Value> = present
        .iter()
        .map(|user| {
            let role = if user["id"] == channel_id {
                "broadcaster"
            } else {
                "moderator"
            };
            json!({
                "id": user["id"],
                "username": user["username"],
                "displayName": user["displayName"],
                "role": role,
            })
        })
        .collect();
    value["mods"] = json!(mods);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::server::YOUTUBE;

    #[test]
    fn youtube_is_asked_the_least() {
        assert!(kept(YOUTUBE, false) > kept(YOUTUBE, true));
        assert!(kept(YOUTUBE, true) > kept(TWITCH, true));
        assert_eq!(kept(KICK, false), KEPT);
    }

    #[test]
    fn who_moderates_counts() {
        let present = [
            json!({ "id": "1", "username": "canal", "displayName": "Canal", "watching": true }),
            json!({ "id": "2", "username": "ana", "displayName": "Ana", "watching": false }),
        ];
        let mut live = json!({ "connected": true, "live": true, "viewers": 10 });
        add_present(&mut live, &present, "1");
        assert_eq!(live["viewers"], 11);
        assert_eq!(live["mods"][0]["role"], "broadcaster");
        assert_eq!(live["mods"][1]["role"], "moderator");
        let mut offline = json!({ "connected": true, "live": false, "viewers": null });
        add_present(&mut offline, &present, "1");
        assert!(offline["viewers"].is_null());
        assert_eq!(offline["mods"].as_array().unwrap().len(), 2);
    }
}
