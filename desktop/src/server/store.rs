//! What the moderator keeps, in the database of the app: the profile (the accounts connected and the one whose name and
//! picture it shows), the channel chosen on each platform, the saved channels of Kick, the groups and a copy of the
//! history of moderation (90 days), which is shared in server-backend. Until 0.2.34 the rest was there too:
//! `import_once` brings it the first time.

use crate::i18n::tr;
use std::collections::BTreeSet;
use std::hash::{DefaultHasher, Hash, Hasher};

use reqwest::Method;
use rusqlite::{OptionalExtension, params};
use serde_json::{Map, Value, json};

use super::{
    KICK, PLATFORMS, TWITCH, YOUTUBE, accounts, backend, db, label, settings, twitch, user_error,
};

/// The account whose name and picture the profile shows.
const DISPLAY_KEY: &str = "profile.display";
/// The data of server-backend is already in the app.
const IMPORTED_KEY: &str = "profile.imported";

pub const OWN_GROUP_ID: &str = "my-channels";
const MAX_GROUP_NAME: usize = 40;
const MAX_GROUPS: usize = 50;
const MAX_SAVED_CHANNELS: usize = 50;

/// The platforms whose channels are chosen and grouped. YouTube is always the live of the account itself.
const MODERATED: [&str; 2] = [TWITCH, KICK];

fn no_account() -> &'static str {
    tr!("moderation.desktop.backend.connectATwitchKickOrYoutubeAccount")
}
fn group_not_found() -> &'static str {
    tr!("moderation.desktop.store.thatGroupNoLongerExists")
}
fn own_group_fixed() -> &'static str {
    tr!("moderation.desktop.store.myChannelsIsCreatedAutomaticallyWithYour")
}

fn database_error(e: rusqlite::Error) -> anyhow::Error {
    tracing::error!("[Store] {e}");
    user_error(
        500,
        tr!("moderation.desktop.store.couldntSaveToTheApplicationDatabase"),
    )
}

fn str_of(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        Value::Number(number) => number.to_string(),
        _ => String::new(),
    }
}

/// A channel as it is kept: id, login, name and picture.
fn channel_fields(channel: &Value) -> Value {
    let mut fields = json!({
        "id": str_of(&channel["id"]),
        "login": str_of(&channel["login"]),
        "name": str_of(&channel["name"]),
    });
    if let Some(url) = channel["avatarUrl"].as_str().filter(|url| !url.is_empty()) {
        fields["avatarUrl"] = json!(url);
    }
    fields
}

// ── Profile ──────────────────────────────────────────────────────────────────────────────────────────────────────────

fn linked_accounts() -> Vec<Value> {
    accounts::connected()
        .into_iter()
        .map(|account| {
            let mut value = json!({
                "provider": account.platform,
                "id": account.id,
                "username": account.username,
                "displayName": account.display_name,
                "needsReconnect": accounts::needs_reconnect(account.platform),
            });
            if let Some(url) = &account.avatar_url {
                value["avatarUrl"] = json!(url);
            }
            value
        })
        .collect()
}

fn own_channel(account: &Value) -> Value {
    channel_fields(&json!({
        "id": account["id"],
        "login": account["username"],
        "name": account["displayName"],
        "avatarUrl": account["avatarUrl"],
    }))
}

fn chosen_channel(platform: &str) -> Option<Value> {
    db::with(|db| {
        db.prepare_cached("SELECT channel FROM chosen_channels WHERE platform = ?")?
            .query_row([platform], |row| row.get::<_, String>(0))
            .optional()
    })
    .ok()
    .flatten()
    .and_then(|text| serde_json::from_str(&text).ok())
}

/// The channel of a platform: the chosen one or, if none, the one of the account itself. Null without the account.
fn selected_channel(accounts: &[Value], platform: &str) -> Value {
    let Some(account) = accounts.iter().find(|a| a["provider"] == platform) else {
        return Value::Null;
    };
    if MODERATED.contains(&platform)
        && let Some(mut channel) = chosen_channel(platform)
    {
        channel["own"] = json!(false);
        return channel;
    }
    let mut channel = own_channel(account);
    // On YouTube the chat is the one of the live the account has.
    if platform == YOUTUBE {
        channel["id"] = json!("");
    }
    channel["own"] = json!(true);
    channel
}

/// The saved channels of Kick, by name.
pub fn saved_channels() -> Vec<Value> {
    let mut channels = db::with(|db| {
        let mut statement =
            db.prepare_cached("SELECT channel FROM saved_channels WHERE platform = ?")?;
        let rows = statement.query_map([KICK], |row| row.get::<_, String>(0))?;
        rows.collect::<rusqlite::Result<Vec<_>>>()
    })
    .unwrap_or_default()
    .iter()
    .filter_map(|text| serde_json::from_str::<Value>(text).ok())
    .collect::<Vec<_>>();
    channels.sort_by_key(|channel| str_of(&channel["name"]).to_lowercase());
    channels
}

fn stored_groups() -> Vec<Value> {
    db::with(|db| {
        let mut statement = db.prepare_cached(
            "SELECT id, name, channels FROM channel_groups ORDER BY created_at, rowid",
        )?;
        let rows = statement.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
            ))
        })?;
        rows.collect::<rusqlite::Result<Vec<_>>>()
    })
    .unwrap_or_default()
    .into_iter()
    .map(|(id, name, channels)| {
        json!({
            "id": id,
            "name": name,
            "channels": serde_json::from_str::<Value>(&channels).unwrap_or_else(|_| json!({})),
        })
    })
    .collect()
}

/// «Mis canales»: the ones of the accounts of Twitch and Kick, always the first. None without any.
fn own_group(accounts: &[Value]) -> Option<Value> {
    let mut channels = Map::new();
    for platform in MODERATED {
        if let Some(account) = accounts.iter().find(|a| a["provider"] == platform) {
            channels.insert(platform.into(), own_channel(account));
        }
    }
    (!channels.is_empty()).then(
        || json!({ "id": OWN_GROUP_ID, "name": tr!("moderation.desktop.store.myChannels"), "channels": channels, "own": true }),
    )
}

/// The profile, with the same form the page had from server-backend. 401 without any account connected.
pub async fn profile() -> anyhow::Result<Value> {
    import_once().await;
    let accounts = linked_accounts();
    if accounts.is_empty() {
        return Err(user_error(401, no_account()));
    }
    let display = settings::get_non_empty(DISPLAY_KEY);
    let shown = accounts
        .iter()
        .find(|a| Some(str_of(&a["provider"])) == display)
        .unwrap_or(&accounts[0]);
    let mut groups: Vec<Value> = own_group(&accounts).into_iter().collect();
    groups.extend(stored_groups());
    let channels: Map<String, Value> = PLATFORMS
        .into_iter()
        .map(|platform| (platform.to_string(), selected_channel(&accounts, platform)))
        .collect();
    Ok(json!({
        "id": "local",
        "name": shown["displayName"],
        "avatarUrl": shown["avatarUrl"],
        "display": shown["provider"],
        "accounts": accounts,
        "channels": channels,
        "savedChannels": saved_channels(),
        "groups": groups,
    }))
}

/// Chooses the account whose name and picture the profile shows.
pub async fn set_display(platform: &'static str) -> anyhow::Result<Value> {
    if accounts::account(platform).is_none() {
        return Err(user_error(
            409,
            tr!(
                "moderation.desktop.store.yourProfileDoesntHaveAnyAccount",
                platform = label(platform)
            ),
        ));
    }
    settings::set(DISPLAY_KEY, platform).map_err(database_error)?;
    profile().await
}

/// Unlinks an account: its channels, saved channels and groups go with it. The last one can't be: there would be no
/// way back in.
pub async fn unlink(platform: &'static str) -> anyhow::Result<Value> {
    if accounts::account(platform).is_none() {
        return profile().await;
    }
    if accounts::connected().len() <= 1 {
        return Err(user_error(
            409,
            tr!("moderation.desktop.store.itIsYourOnlyLinkedAccountAdd"),
        ));
    }
    accounts::disconnect(platform);
    db::with(|db| {
        db.execute("DELETE FROM chosen_channels WHERE platform = ?", [platform])?;
        db.execute("DELETE FROM saved_channels WHERE platform = ?", [platform])
    })
    .map_err(database_error)?;
    if MODERATED.contains(&platform) {
        remove_from_groups(platform, None).map_err(database_error)?;
    }
    profile().await
}

// ── Channels ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/// Chooses the channel moderated on Twitch or Kick; without `id`, the one of the account itself.
pub async fn choose_channel(platform: &'static str, id: Option<String>) -> anyhow::Result<Value> {
    let channel = match &id {
        None => None,
        Some(id) => {
            let found = if platform == KICK {
                saved_channels()
                    .into_iter()
                    .find(|c| str_of(&c["id"]) == *id)
            } else {
                twitch::get_users(std::slice::from_ref(id))
                    .await?
                    .into_iter()
                    .next()
            };
            Some(found.ok_or_else(|| {
                user_error(
                    404,
                    tr!(
                        "moderation.desktop.store.thatChannelWasNotFound",
                        platform = label(platform)
                    ),
                )
            })?)
        }
    };
    db::with(|db| match &channel {
        Some(channel) => db.execute(
            "INSERT INTO chosen_channels (platform, channel) VALUES (?1, ?2)
             ON CONFLICT(platform) DO UPDATE SET channel = excluded.channel",
            params![platform, channel_fields(channel).to_string()],
        ),
        None => db.execute("DELETE FROM chosen_channels WHERE platform = ?", [platform]),
    })
    .map_err(database_error)?;
    profile().await
}

/// Saves a channel of Kick (the app checked, in Kick, that the account moderates it). If it was there, its name and
/// picture are updated.
pub async fn save_channel(channel: &Value) -> anyhow::Result<Value> {
    let channel = channel_fields(channel);
    let id = str_of(&channel["id"]);
    let others = saved_channels()
        .iter()
        .filter(|c| str_of(&c["id"]) != id)
        .count();
    if others >= MAX_SAVED_CHANNELS {
        return Err(user_error(
            409,
            tr!(
                "moderation.desktop.store.youCantSaveMoreThanChannels",
                max = MAX_SAVED_CHANNELS
            ),
        ));
    }
    insert_saved(&channel).map_err(database_error)?;
    profile().await
}

fn insert_saved(channel: &Value) -> rusqlite::Result<usize> {
    db::with(|db| {
        db.execute(
            "INSERT INTO saved_channels (platform, id, channel) VALUES (?1, ?2, ?3)
             ON CONFLICT(platform, id) DO UPDATE SET channel = excluded.channel",
            params![KICK, str_of(&channel["id"]), channel.to_string()],
        )
    })
}

/// It also leaves the groups and, if it was the chosen one, the channel goes back to the one of the account itself.
pub async fn remove_saved_channel(id: &str) -> anyhow::Result<Value> {
    db::with(|db| {
        db.execute(
            "DELETE FROM saved_channels WHERE platform = ?1 AND id = ?2",
            params![KICK, id],
        )?;
        db.execute(
            "DELETE FROM chosen_channels WHERE platform = ?1 AND json_extract(channel, '$.id') = ?2",
            params![KICK, id],
        )
    })
    .map_err(database_error)?;
    remove_from_groups(KICK, Some(id)).map_err(database_error)?;
    profile().await
}

// ── Groups ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/// Removes from the groups a channel no longer moderated or, without `id`, the ones of the platform. The empty ones go.
fn remove_from_groups(platform: &str, id: Option<&str>) -> rusqlite::Result<()> {
    for mut group in stored_groups() {
        let Some(channel) = group["channels"].get(platform) else {
            continue;
        };
        if id.is_some_and(|id| str_of(&channel["id"]) != id) {
            continue;
        }
        let group_id = str_of(&group["id"]);
        if let Some(channels) = group["channels"].as_object_mut() {
            channels.remove(platform);
        }
        db::with(|db| {
            if group["channels"].as_object().is_none_or(Map::is_empty) {
                db.execute("DELETE FROM channel_groups WHERE id = ?", [&group_id])
            } else {
                db.execute(
                    "UPDATE channel_groups SET channels = ?1 WHERE id = ?2",
                    params![group["channels"].to_string(), group_id],
                )
            }
        })?;
    }
    Ok(())
}

/// A channel that can be in a group: the one of the account itself, one it moderates or the one that was there.
async fn group_channel(
    profile: &Value,
    platform: &'static str,
    id: &str,
    current: Option<&Value>,
) -> anyhow::Result<Value> {
    let Some(account) = profile["accounts"]
        .as_array()
        .and_then(|list| list.iter().find(|a| a["provider"] == platform))
    else {
        return Err(user_error(
            409,
            tr!(
                "moderation.desktop.store.linkYourAccountFromYourProfile",
                platform = label(platform)
            ),
        ));
    };
    if str_of(&account["id"]) == id {
        return Ok(own_channel(account));
    }
    if let Some(current) = current.filter(|c| str_of(&c["id"]) == id) {
        return Ok(channel_fields(current));
    }
    let moderated = if platform == TWITCH {
        twitch::get_moderated_channels().await?
    } else {
        saved_channels()
    };
    moderated
        .iter()
        .find(|c| str_of(&c["id"]) == id)
        .map(channel_fields)
        .ok_or_else(|| {
            user_error(
                403,
                tr!(
                    "moderation.desktop.store.thatChannelIsNotOneOfThose",
                    platform = label(platform)
                ),
            )
        })
}

/// `{ name, channels: { twitch: id, kick: id } }`, with the data of each channel.
async fn read_group(
    profile: &Value,
    fields: &Value,
    current: Option<&Value>,
) -> anyhow::Result<(String, Value)> {
    let name = fields["name"]
        .as_str()
        .unwrap_or_default()
        .trim()
        .to_string();
    if name.is_empty() {
        return Err(user_error(
            400,
            tr!("moderation.desktop.store.enterANameForTheGroup"),
        ));
    }
    if name.chars().count() > MAX_GROUP_NAME {
        return Err(user_error(
            400,
            tr!(
                "moderation.desktop.store.theGroupNameCantHaveMoreThan",
                max = MAX_GROUP_NAME
            ),
        ));
    }
    let mut channels = Map::new();
    for platform in MODERATED {
        let id = str_of(&fields["channels"][platform]);
        if !id.is_empty() {
            let current = current.and_then(|group| group["channels"].get(platform));
            channels.insert(
                platform.into(),
                group_channel(profile, platform, &id, current).await?,
            );
        }
    }
    if channels.is_empty() {
        return Err(user_error(
            400,
            tr!("moderation.desktop.store.chooseAtLeastOneChannel"),
        ));
    }
    Ok((name, Value::Object(channels)))
}

fn new_group_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

pub async fn add_group(fields: &Value) -> anyhow::Result<Value> {
    let current = profile().await?;
    if stored_groups().len() >= MAX_GROUPS {
        return Err(user_error(
            409,
            tr!(
                "moderation.desktop.store.youCantHaveMoreThanGroups",
                max = MAX_GROUPS
            ),
        ));
    }
    let (name, channels) = read_group(&current, fields, None).await?;
    insert_group(&new_group_id(), &name, &channels).map_err(database_error)?;
    profile().await
}

fn insert_group(id: &str, name: &str, channels: &Value) -> rusqlite::Result<usize> {
    db::with(|db| {
        db.execute(
            "INSERT OR IGNORE INTO channel_groups (id, name, channels, created_at) VALUES (?1, ?2, ?3, ?4)",
            params![id, name, channels.to_string(), db::now_ms()],
        )
    })
}

pub async fn update_group(id: &str, fields: &Value) -> anyhow::Result<Value> {
    if id == OWN_GROUP_ID {
        return Err(user_error(400, own_group_fixed()));
    }
    let current = profile().await?;
    let Some(group) = stored_groups().into_iter().find(|g| g["id"] == id) else {
        return Err(user_error(404, group_not_found()));
    };
    let (name, channels) = read_group(&current, fields, Some(&group)).await?;
    let changed = db::with(|db| {
        db.execute(
            "UPDATE channel_groups SET name = ?1, channels = ?2 WHERE id = ?3",
            params![name, channels.to_string(), id],
        )
    })
    .map_err(database_error)?;
    if changed == 0 {
        return Err(user_error(404, group_not_found()));
    }
    profile().await
}

pub async fn remove_group(id: &str) -> anyhow::Result<Value> {
    if id == OWN_GROUP_ID {
        return Err(user_error(400, own_group_fixed()));
    }
    db::with(|db| db.execute("DELETE FROM channel_groups WHERE id = ?", [id]))
        .map_err(database_error)?;
    profile().await
}

// ── History of moderation ────────────────────────────────────────────────────────────────────────────────────────────

const PAGE_SIZE: usize = 50;
/// Kept 90 days.
const KEEP_MS: i64 = 90 * 86_400_000;
/// What just happened is saved, with some margin for the clock of the PC.
const MAX_AGE_MS: i64 = 10 * 60_000;
/// The rewards come with the time they were claimed, even if accepted or rejected days later.
const MAX_REDEMPTION_AGE_MS: i64 = 90 * 86_400_000;
/// The same action, seen twice within this time (by the chat and by the notice), is saved once.
const SAME_MS: i64 = 10_000;
const MAX_LOG_TEXT: usize = 500;
pub const MAX_LOG_ENTRIES: usize = 100;

const SANCTIONS: &[&str] = &[
    "ban",
    "timeout",
    "unban",
    "untimeout",
    "warn",
    "approve_unban_request",
    "deny_unban_request",
];
const MESSAGES: &[&str] = &["delete", "clear", "automod_allow", "automod_deny"];
const CHANNEL: &[&str] = &[
    "emoteonly",
    "emoteonlyoff",
    "followers",
    "followersoff",
    "slow",
    "slowoff",
    "subscribers",
    "subscribersoff",
    "uniquechat",
    "uniquechatoff",
    "shield",
    "shieldoff",
    "add_blocked_term",
    "remove_blocked_term",
    "add_permitted_term",
    "remove_permitted_term",
    "mod",
    "unmod",
    "vip",
    "unvip",
    "raid",
    "unraid",
];
const REWARDS: &[&str] = &["redemption"];
const REDEMPTION_STATUSES: [&str; 3] = ["pending", "accepted", "rejected"];

fn category_actions(category: &str) -> Option<&'static [&'static str]> {
    match category {
        "sanctions" => Some(SANCTIONS),
        "messages" => Some(MESSAGES),
        "channel" => Some(CHANNEL),
        "rewards" => Some(REWARDS),
        _ => None,
    }
}

fn is_log_action(action: &str) -> bool {
    [SANCTIONS, MESSAGES, CHANNEL, REWARDS]
        .iter()
        .any(|list| list.contains(&action))
}

/// The text of a field, trimmed and cut; None if empty.
fn read_text(value: &Value, max: usize) -> Option<String> {
    let text: String = value.as_str()?.trim().chars().take(max).collect();
    (!text.is_empty()).then_some(text)
}

fn read_number(value: &Value, max: f64) -> Option<i64> {
    value
        .as_f64()
        .filter(|n| *n >= 0.0 && *n < max)
        .map(|n| n.round() as i64)
}

/// An action the page sends; None if it isn't valid. Without the id and with `at` apart.
fn read_entry(value: &Value, platform: &str, now: i64) -> Option<(i64, Map<String, Value>)> {
    let action = value["action"].as_str().filter(|a| is_log_action(a))?;
    let at = value["at"].as_f64()? as i64;
    let age = now - at;
    let max_age = if action == "redemption" {
        MAX_REDEMPTION_AGE_MS
    } else {
        MAX_AGE_MS
    };
    if age < -MAX_AGE_MS || age > max_age {
        return None;
    }
    let mut entry = Map::new();
    entry.insert("platform".into(), json!(platform));
    entry.insert("action".into(), json!(action));
    let mut put = |key: &str, value: Option<Value>| {
        if let Some(value) = value {
            entry.insert(key.into(), value);
        }
    };
    put(
        "moderator",
        read_text(&value["moderator"], 60).map(Value::from),
    );
    put("target", read_text(&value["target"], 60).map(Value::from));
    put(
        "targetId",
        value["targetId"]
            .as_str()
            .filter(|id| (1..=15).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit()))
            .map(Value::from),
    );
    put(
        "seconds",
        read_number(&value["seconds"], 1e9).map(Value::from),
    );
    put(
        "detail",
        read_text(&value["detail"], MAX_LOG_TEXT).map(Value::from),
    );
    put("source", read_text(&value["source"], 60).map(Value::from));
    put("ref", read_text(&value["ref"], 60).map(Value::from));
    if action == "redemption" {
        put("reward", read_text(&value["reward"], 100).map(Value::from));
        put("cost", read_number(&value["cost"], 1e12).map(Value::from));
        put(
            "status",
            value["status"]
                .as_str()
                .filter(|s| REDEMPTION_STATUSES.contains(s))
                .map(Value::from),
        );
    }
    Some((at, entry))
}

/// The identifier of an action: the same however many times it is sent. `offset`, the previous or the next margin.
fn entry_id(channel: &str, at: i64, entry: &Map<String, Value>, offset: i64) -> String {
    let field = |key: &str| entry.get(key).cloned().unwrap_or(Value::Null);
    // Twitch identifies the rewards with text one way in the chat and another in the notices: they go by the text.
    let reference = if entry.get("action") == Some(&json!("redemption"))
        && entry.get("platform") == Some(&json!(TWITCH))
        && entry.contains_key("detail")
    {
        Value::Null
    } else {
        field("ref")
    };
    let target = entry
        .get("targetId")
        .or_else(|| entry.get("target"))
        .cloned()
        .unwrap_or(Value::Null);
    let content = json!([
        channel,
        field("action"),
        field("moderator"),
        target,
        field("detail"),
        field("source"),
        reference,
        at.div_euclid(SAME_MS) + offset,
    ]);
    let mut hasher = DefaultHasher::new();
    content.to_string().hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

fn saved_entry(id: &str) -> rusqlite::Result<Option<(i64, Map<String, Value>)>> {
    db::with(|db| {
        db.prepare_cached("SELECT at, entry FROM moderation_log WHERE id = ?")?
            .query_row([id], |row| {
                Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
            })
            .optional()
    })
    .map(|row| {
        row.and_then(|(at, text)| {
            serde_json::from_str::<Map<String, Value>>(&text)
                .ok()
                .map(|entry| (at, entry))
        })
    })
}

fn write_entry(
    id: &str,
    channel: &str,
    at: i64,
    entry: &Map<String, Value>,
) -> rusqlite::Result<usize> {
    db::with(|db| {
        db.prepare_cached(
            "INSERT INTO moderation_log (id, channel, action, at, target_id, entry) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(id) DO UPDATE SET entry = excluded.entry",
        )?
        .execute(params![
            id,
            channel,
            entry.get("action").map(str_of).unwrap_or_default(),
            at,
            entry.get("targetId").map(str_of),
            Value::Object(entry.clone()).to_string(),
        ])
    })
}

/// Saves what the page has seen happen in the channel (`platform:id`).
pub fn add_entries(channel: &str, platform: &str, values: &Value) -> anyhow::Result<()> {
    let Some(values) = values.as_array().filter(|v| v.len() <= MAX_LOG_ENTRIES) else {
        return Err(user_error(
            400,
            tr!("moderation.desktop.store.theHistorySentIsNotValid"),
        ));
    };
    let now = db::now_ms();
    db::with(|db| db.execute("DELETE FROM moderation_log WHERE at < ?", [now - KEEP_MS]))
        .map_err(database_error)?;
    // In order: a reward is claimed before it is accepted.
    for (at, mut entry) in values.iter().filter_map(|v| read_entry(v, platform, now)) {
        let near = [-1, 1].into_iter().find_map(|offset| {
            let id = entry_id(channel, at, &entry, offset);
            match saved_entry(&id) {
                Ok(Some((saved_at, saved))) if (saved_at - at).abs() < SAME_MS => Some((id, saved)),
                _ => None,
            }
        });
        let id = near
            .as_ref()
            .map(|(id, _)| id.clone())
            .unwrap_or_else(|| entry_id(channel, at, &entry, 0));
        let saved = match near {
            Some((_, saved)) => Some(saved),
            None => saved_entry(&id)
                .map_err(database_error)?
                .map(|(_, saved)| saved),
        };
        let redemption = entry.get("action") == Some(&json!("redemption"));
        // Of a reward more is known later: its name, and if it was accepted or rejected. «Pending» only counts when
        // it is saved: that notice can arrive late.
        let pending = entry.get("status") == Some(&json!("pending"));
        let merged = match saved {
            Some(_) if !redemption => continue,
            Some(mut saved) => {
                for key in ["reward", "cost", "status"] {
                    if let Some(value) = entry.remove(key)
                        && !(key == "status" && pending)
                    {
                        saved.insert(key.into(), value);
                    }
                }
                saved
            }
            None => entry,
        };
        write_entry(&id, channel, at, &merged).map_err(database_error)?;
    }
    Ok(())
}

/// Keeps in the app the actions the server gave of a channel (`platform:id`): the copy shown when it can't be reached.
/// The ones saved here of the same action are replaced by the one of the server. Answers how many are new.
pub fn cache_remote(channel: &str, entries: &[Value]) -> usize {
    let mut count = 0;
    for entry in entries {
        let (Some(id), Some(at)) = (entry["id"].as_str(), entry["at"].as_i64()) else {
            continue;
        };
        let mut fields = entry.as_object().cloned().unwrap_or_default();
        fields.remove("id");
        fields.remove("at");
        let action = fields.get("action").map(str_of).unwrap_or_default();
        let target_id = fields.get("targetId").map(str_of);
        let saved = db::with(|db| {
            db.prepare_cached(
                "DELETE FROM moderation_log WHERE channel = ?1 AND action = ?2 AND IFNULL(target_id, '') = IFNULL(?3, '')
                 AND ABS(at - ?4) < ?5 AND id != ?6",
            )?
            .execute(params![channel, action, target_id, at, SAME_MS, id])?;
            db.prepare_cached(
                "INSERT INTO moderation_log (id, channel, action, at, target_id, entry) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT(id) DO UPDATE SET entry = excluded.entry",
            )?
            .execute(params![
                id,
                channel,
                action,
                at,
                target_id,
                Value::Object(fields).to_string()
            ])
        });
        match saved {
            Ok(_) => count += 1,
            Err(e) => tracing::error!("[Store] {e}"),
        }
    }
    count
}

/// The latest of those channels (`platform:id`), from the most recent.
pub fn get_entries(
    channels: &[String],
    before: i64,
    category: Option<&str>,
    target_id: Option<&str>,
) -> anyhow::Result<Value> {
    let actions = category.and_then(category_actions);
    let mut sql = format!(
        "SELECT id, at, entry FROM moderation_log WHERE channel IN ({}) AND at < ?",
        vec!["?"; channels.len()].join(", ")
    );
    let mut values: Vec<rusqlite::types::Value> = channels
        .iter()
        .map(|c| rusqlite::types::Value::Text(c.clone()))
        .collect();
    values.push(rusqlite::types::Value::Integer(before));
    let list = actions.unwrap_or(REWARDS);
    sql.push_str(&format!(
        " AND action {} ({})",
        if actions.is_some() { "IN" } else { "NOT IN" },
        vec!["?"; list.len()].join(", ")
    ));
    values.extend(
        list.iter()
            .map(|a| rusqlite::types::Value::Text((*a).into())),
    );
    if let Some(target_id) = target_id {
        sql.push_str(" AND target_id = ?");
        values.push(rusqlite::types::Value::Text(target_id.into()));
    }
    sql.push_str(&format!(" ORDER BY at DESC LIMIT {}", PAGE_SIZE + 1));
    let rows = db::with(|db| {
        let mut statement = db.prepare(&sql)?;
        let rows = statement.query_map(rusqlite::params_from_iter(values), |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, String>(2)?,
            ))
        })?;
        rows.collect::<rusqlite::Result<Vec<_>>>()
    })
    .map_err(database_error)?;
    let more = rows.len() > PAGE_SIZE;
    let entries: Vec<Value> = rows
        .into_iter()
        .take(PAGE_SIZE)
        .map(|(id, at, text)| {
            let mut entry: Map<String, Value> = serde_json::from_str(&text).unwrap_or_default();
            entry.insert("id".into(), json!(id));
            entry.insert("at".into(), json!(at));
            Value::Object(entry)
        })
        .collect();
    Ok(json!({ "entries": entries, "more": more, "errors": [] }))
}

// ── What was in server-backend ───────────────────────────────────────────────────────────────────────────────────────

static IMPORT: tokio::sync::Mutex<bool> = tokio::sync::Mutex::const_new(false);

/// The most pages of history brought of each channel (50 each).
const MAX_IMPORT_PAGES: usize = 200;

/// Brings, once, what the profile had in server-backend: the account shown, the chosen channels, the saved channels
/// of Kick, the groups and the history of their channels. If the backend can't be reached, it is tried again later.
async fn import_once() {
    let mut done = IMPORT.lock().await;
    if *done {
        return;
    }
    if settings::get_non_empty(IMPORTED_KEY).is_some() || accounts::connected().is_empty() {
        *done = settings::get_non_empty(IMPORTED_KEY).is_some();
        return;
    }
    match import().await {
        Ok(()) => {
            settings::set_logged(IMPORTED_KEY, "true");
            *done = true;
        }
        Err(e) => {
            let (status, message) = super::error_parts(&e);
            // Without a profile there (or with the accounts not valid for it) there is nothing to bring.
            if status == 401 || status == 404 {
                settings::set_logged(IMPORTED_KEY, "true");
                *done = true;
            } else {
                tracing::warn!(
                    "[Store] No se ha podido traer el perfil de Wavyn ({status}): {message}"
                );
            }
        }
    }
}

async fn import() -> anyhow::Result<()> {
    let remote = backend::call(Method::GET, "/profile", None).await?;
    tracing::info!("[Store] Trayendo el perfil de Wavyn a la aplicación...");

    if let Some(platform) = remote["display"].as_str().and_then(super::platform_of) {
        settings::set_logged(DISPLAY_KEY, platform);
    }
    let mut channels = BTreeSet::new();
    for platform in MODERATED {
        if let Some(account) = accounts::account(platform) {
            channels.insert(format!("{platform}:{}", account.id));
        }
        let chosen = &remote["channels"][platform];
        if chosen.is_object() && chosen["own"] == false {
            let channel = channel_fields(chosen);
            channels.insert(format!("{platform}:{}", str_of(&channel["id"])));
            db::with(|db| {
                db.execute(
                    "INSERT OR IGNORE INTO chosen_channels (platform, channel) VALUES (?1, ?2)",
                    params![platform, channel.to_string()],
                )
            })
            .map_err(database_error)?;
        }
    }
    for channel in remote["savedChannels"].as_array().into_iter().flatten() {
        let channel = channel_fields(channel);
        channels.insert(format!("{KICK}:{}", str_of(&channel["id"])));
        insert_saved(&channel).map_err(database_error)?;
    }
    for group in remote["groups"].as_array().into_iter().flatten() {
        if group["own"] == true {
            continue;
        }
        let mut kept = Map::new();
        for platform in MODERATED {
            if let Some(channel) = group["channels"].get(platform).filter(|c| c.is_object()) {
                let channel = channel_fields(channel);
                channels.insert(format!("{platform}:{}", str_of(&channel["id"])));
                kept.insert(platform.into(), channel);
            }
        }
        if !kept.is_empty() {
            let id = Some(str_of(&group["id"]))
                .filter(|id| !id.is_empty())
                .unwrap_or_else(new_group_id);
            insert_group(&id, &str_of(&group["name"]), &Value::Object(kept))
                .map_err(database_error)?;
        }
    }

    let mut imported = 0;
    for channel in &channels {
        for category in [None, Some("rewards")] {
            imported += import_history(channel, category).await;
        }
    }
    tracing::info!(
        "[Store] Perfil traído: {} canales guardados, {} grupos y {imported} acciones del historial.",
        saved_channels().len(),
        stored_groups().len()
    );
    Ok(())
}

/// The history of a channel in the backend, page by page. Answers how many actions it brought.
async fn import_history(channel: &str, category: Option<&str>) -> usize {
    let mut before = db::now_ms();
    let mut count = 0;
    for _ in 0..MAX_IMPORT_PAGES {
        let mut query = format!(
            "/moderation-log?channel={}&before={before}",
            channel.replace(':', "%3A")
        );
        if let Some(category) = category {
            query.push_str(&format!("&category={category}"));
        }
        let page = match backend::call(Method::GET, &query, None).await {
            Ok(page) => page,
            Err(e) => {
                tracing::warn!("[Store] Sin el historial de {channel}: {e}");
                break;
            }
        };
        let entries = page["entries"].as_array().cloned().unwrap_or_default();
        count += cache_remote(channel, &entries);
        match entries.last().and_then(|entry| entry["at"].as_i64()) {
            Some(at) if page["more"] == true => before = at,
            _ => break,
        }
    }
    count
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_entries_are_checked() {
        let now = 1_000_000_000;
        let (at, entry) = read_entry(
            &json!({ "action": "timeout", "at": now, "target": " Pesado ", "targetId": "22", "seconds": 59.6, "detail": "" }),
            TWITCH,
            now,
        )
        .unwrap();
        assert_eq!(at, now);
        assert_eq!(entry["target"], "Pesado");
        assert_eq!(entry["targetId"], "22");
        assert_eq!(entry["seconds"], 60);
        assert!(!entry.contains_key("detail"));

        assert!(read_entry(&json!({ "action": "nope", "at": now }), TWITCH, now).is_none());
        assert!(
            read_entry(
                &json!({ "action": "ban", "at": now - MAX_AGE_MS - 1 }),
                TWITCH,
                now
            )
            .is_none()
        );
        assert!(
            read_entry(
                &json!({ "action": "redemption", "at": now - 86_400_000 }),
                TWITCH,
                now
            )
            .is_some()
        );
        assert!(
            read_entry(
                &json!({ "action": "ban", "at": now, "targetId": "x1" }),
                TWITCH,
                now
            )
            .unwrap()
            .1
            .get("targetId")
            .is_none()
        );
    }

    #[test]
    fn the_same_action_has_the_same_id() {
        let (at, entry) = read_entry(
            &json!({ "action": "ban", "at": 25_000, "targetId": "7" }),
            KICK,
            25_000,
        )
        .unwrap();
        let id = entry_id("kick:1", at, &entry, 0);
        assert_eq!(id, entry_id("kick:1", 29_999, &entry, 0));
        assert_ne!(id, entry_id("kick:2", at, &entry, 0));
        assert_eq!(entry_id("kick:1", 35_000, &entry, -1), id);
    }

    /// The history in a database of its own, in a temporary folder.
    #[test]
    fn the_history_is_saved_once_and_filtered() {
        let folder =
            std::env::temp_dir().join(format!("wavyn-moderation-test-{}", std::process::id()));
        // Only this test opens the database.
        unsafe { std::env::set_var("APPDATA", &folder) };
        super::super::paths::create();
        db::init().unwrap();

        let now = db::now_ms();
        let ban = json!({ "action": "ban", "at": now, "target": "Pesado", "targetId": "22", "moderator": "Mod" });
        let claimed = json!({ "action": "redemption", "at": now - 1000, "ref": "r1", "reward": "Hidrátate", "status": "pending" });
        add_entries("twitch:1", TWITCH, &json!([ban, claimed])).unwrap();
        // The same ban, seen again a moment later, and the reward accepted.
        let mut again = ban.clone();
        again["at"] = json!(now + 2000);
        let accepted =
            json!({ "action": "redemption", "at": now - 1000, "ref": "r1", "status": "accepted" });
        add_entries("twitch:1", TWITCH, &json!([again, accepted])).unwrap();
        add_entries(
            "kick:9",
            KICK,
            &json!([{ "action": "timeout", "at": now, "targetId": "5", "seconds": 60 }]),
        )
        .unwrap();

        let all = get_entries(&["twitch:1".into()], now + 60_000, None, None).unwrap();
        let entries = all["entries"].as_array().unwrap();
        assert_eq!(entries.len(), 1, "{all}");
        assert_eq!(entries[0]["action"], "ban");
        assert_eq!(entries[0]["moderator"], "Mod");

        let rewards =
            get_entries(&["twitch:1".into()], now + 60_000, Some("rewards"), None).unwrap();
        assert_eq!(rewards["entries"][0]["status"], "accepted");
        assert_eq!(rewards["entries"][0]["reward"], "Hidrátate");

        let both = get_entries(
            &["twitch:1".into(), "kick:9".into()],
            now + 60_000,
            Some("sanctions"),
            None,
        )
        .unwrap();
        assert_eq!(both["entries"].as_array().unwrap().len(), 2);
        let of_user = get_entries(&["kick:9".into()], now + 60_000, None, Some("5")).unwrap();
        assert_eq!(of_user["entries"][0]["seconds"], 60);
        assert_eq!(
            get_entries(&["kick:9".into()], now, None, None).unwrap()["entries"],
            json!([])
        );

        db::close();
        let _ = std::fs::remove_dir_all(folder);
    }

    #[test]
    fn the_categories_have_their_actions() {
        assert_eq!(category_actions("rewards"), Some(REWARDS));
        assert!(category_actions("sanctions").unwrap().contains(&"ban"));
        assert!(category_actions("all").is_none());
        assert!(is_log_action("shieldoff"));
    }
}
