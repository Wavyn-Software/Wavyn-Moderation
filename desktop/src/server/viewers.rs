//! The viewers of the channels of the chat in each platform. Every window asks for them each little while: here they are kept
//! for a moment. YouTube the longest, since its quota is shared by all the users of Wavyn.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::{KICK, TWITCH, kick, twitch, youtube};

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
}
