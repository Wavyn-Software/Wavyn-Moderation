//! The channels the account moderates and are live, and what is moderated in /moderate/:id (src/.server/live.ts of the
//! web). The profile is the one of store.rs.

use crate::i18n::tr;
use serde_json::{Map, Value, json};

use super::{KICK, TWITCH, error_parts, kick, label, twitch};

/// The platforms whose channels are moderated (YouTube is always the own live).
const MODERATED: [&str; 2] = [TWITCH, KICK];

fn account<'a>(profile: &'a Value, platform: &str) -> Option<&'a Value> {
    profile["accounts"]
        .as_array()?
        .iter()
        .find(|account| account["provider"] == platform)
}

/// The channel of the account itself.
fn own_channel(profile: &Value, platform: &str) -> Option<Value> {
    let account = account(profile, platform)?;
    Some(json!({
        "id": account["id"],
        "login": account["username"],
        "name": account["displayName"],
        "avatarUrl": account["avatarUrl"],
    }))
}

fn groups(profile: &Value) -> &[Value] {
    profile["groups"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or(&[])
}

fn str_of(value: &Value) -> String {
    value.as_str().unwrap_or_default().to_string()
}

/// The lives of the own channel, the ones it moderates and the ones of its groups.
async fn streams(profile: &Value, platform: &'static str) -> anyhow::Result<Vec<Value>> {
    let Some(own) = own_channel(profile, platform) else {
        return Ok(Vec::new());
    };
    let grouped: Vec<Value> = groups(profile)
        .iter()
        .filter_map(|group| group["channels"].get(platform).cloned())
        .filter(|channel| channel.is_object())
        .collect();

    if platform == KICK {
        let mut channels = vec![own];
        channels.extend(
            profile["savedChannels"]
                .as_array()
                .cloned()
                .unwrap_or_default(),
        );
        channels.extend(grouped);
        return kick::get_streams(&channels).await;
    }

    let mut ids = vec![str_of(&own["id"])];
    for id in twitch::get_moderated_ids()
        .await?
        .into_iter()
        .chain(grouped.iter().map(|channel| str_of(&channel["id"])))
    {
        if !ids.contains(&id) {
            ids.push(id);
        }
    }
    twitch::get_streams(&ids).await
}

fn viewers(target: &Value) -> i64 {
    target["streams"]
        .as_object()
        .map(|streams| {
            streams
                .values()
                .map(|stream| stream["viewers"].as_i64().unwrap_or(0))
                .sum()
        })
        .unwrap_or(0)
}

/// The channels the account moderates and are live. The ones of a group go together.
pub async fn get_live_targets(profile: &Value) -> Value {
    let mut errors: Vec<String> = Vec::new();
    let mut targets: Vec<Value> = Vec::new();
    let (twitch_streams, kick_streams) =
        tokio::join!(streams(profile, TWITCH), streams(profile, KICK));

    for (platform, result) in [(TWITCH, twitch_streams), (KICK, kick_streams)] {
        let found = match result {
            Ok(found) => found,
            Err(e) => {
                let name = label(platform);
                errors.push(match e.downcast_ref::<super::UserError>() {
                    // What the user has to solve (an account to connect again) isn't a failure of the app
                    Some(_) => {
                        tracing::warn!("[Directos] No se pudieron consultar los de {name}: {e:#}");
                        error_parts(&e).1
                    }
                    None => {
                        tracing::error!("[Directos] No se pudieron consultar los de {name}: {e:#}");
                        tr!(
                            "moderation.desktop.live.couldntGetTheStreams",
                            platform = name
                        )
                    }
                });
                continue;
            }
        };
        let own_id = account(profile, platform).map(|account| str_of(&account["id"]));
        for stream in found {
            let channel = &stream["channel"];
            let id = str_of(&channel["id"]);
            let group = groups(profile)
                .iter()
                .find(|group| group["channels"][platform]["id"] == id.as_str());
            let target_id = match group {
                Some(group) => str_of(&group["id"]),
                None => format!("{platform}-{id}"),
            };
            let index = match targets
                .iter()
                .position(|target| target["id"] == target_id.as_str())
            {
                Some(index) => index,
                None => {
                    targets.push(json!({
                        "id": target_id,
                        "name": group.map(|group| group["name"].clone()).unwrap_or_else(|| channel["name"].clone()),
                        "avatarUrl": channel["avatarUrl"],
                        "own": false,
                        "streams": {},
                    }));
                    targets.len() - 1
                }
            };
            let target = &mut targets[index];
            if own_id.as_deref() == Some(id.as_str()) {
                target["own"] = json!(true);
            }
            target["streams"][platform] = stream.clone();
        }
    }

    targets.sort_by_key(|target| std::cmp::Reverse(viewers(target)));
    json!({ "targets": targets, "errors": errors })
}

async fn find_channel(
    profile: &Value,
    platform: &'static str,
    id: &str,
) -> anyhow::Result<Option<Value>> {
    let Some(own) = own_channel(profile, platform) else {
        return Ok(None);
    };
    if own["id"] == id {
        return Ok(Some(own));
    }
    if platform == KICK {
        return Ok(profile["savedChannels"]
            .as_array()
            .and_then(|saved| saved.iter().find(|channel| channel["id"] == id))
            .cloned());
    }
    if !twitch::get_moderated_ids()
        .await?
        .iter()
        .any(|moderated| moderated == id)
    {
        return Ok(None);
    }
    Ok(twitch::get_users(&[id.to_string()])
        .await?
        .into_iter()
        .next())
}

/// `twitch-123` → the platform and the id.
fn parse_target(target_id: &str) -> Option<(&'static str, &str)> {
    let (platform, id) = target_id.split_once('-')?;
    let platform = MODERATED.into_iter().find(|p| *p == platform)?;
    let valid = (1..=15).contains(&id.len()) && id.chars().all(|c| c.is_ascii_digit());
    valid.then_some((platform, id))
}

/// What is moderated in `/moderate/:id`: a group or a channel. None if it doesn't exist or isn't moderated.
pub async fn get_moderation_target(
    profile: &Value,
    target_id: &str,
) -> anyhow::Result<Option<Value>> {
    let group = groups(profile)
        .iter()
        .find(|group| group["id"] == target_id);
    let mut found: Map<String, Value> = group
        .and_then(|group| group["channels"].as_object().cloned())
        .unwrap_or_default();

    if group.is_none() {
        let Some((platform, id)) = parse_target(target_id) else {
            return Ok(None);
        };
        if let Some(channel) = find_channel(profile, platform, id).await? {
            found.insert(platform.into(), channel);
        }
    }

    let mut channels = json!({ "twitch": null, "kick": null, "youtube": null });
    for platform in MODERATED {
        if let Some(channel) = found.get(platform).filter(|channel| channel.is_object()) {
            let mut channel = channel.clone();
            let own =
                account(profile, platform).is_some_and(|account| account["id"] == channel["id"]);
            channel["own"] = json!(own);
            channels[platform] = channel;
        }
    }

    let name = group
        .map(|group| group["name"].clone())
        .or_else(|| channels["twitch"].get("name").cloned())
        .or_else(|| channels["kick"].get("name").cloned())
        .filter(|name| name.as_str().is_some_and(|name| !name.is_empty()));
    Ok(name.map(|name| json!({ "name": name, "channels": channels })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn targets() {
        assert_eq!(parse_target("twitch-123"), Some((TWITCH, "123")));
        assert_eq!(parse_target("kick-9"), Some((KICK, "9")));
        assert_eq!(parse_target("youtube-1"), None);
        assert_eq!(parse_target("twitch-abc"), None);
        assert_eq!(parse_target("twitch-1234567890123456"), None);
    }

    #[tokio::test]
    async fn groups_without_requests() {
        let profile = json!({
            "accounts": [{ "provider": "twitch", "id": "1", "username": "yo", "displayName": "Yo" }],
            "groups": [{ "id": "g", "name": "Grupo", "channels": { "twitch": { "id": "1", "login": "yo", "name": "Yo" } } }],
        });
        let target = get_moderation_target(&profile, "g").await.unwrap().unwrap();
        assert_eq!(target["name"], "Grupo");
        assert_eq!(target["channels"]["twitch"]["own"], true);
        assert!(target["channels"]["kick"].is_null());
        assert!(
            get_moderation_target(&profile, "otro")
                .await
                .unwrap()
                .is_none()
        );
    }
}
