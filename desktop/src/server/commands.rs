//! The commands of the chat field (/title, /slow 30, /ban...) in the chats chosen (src/.server/commands.ts of the web).
//! The page parses the text (src/shared/ChatCommands.ts) and sends the command already read.

use crate::i18n::tr;
use reqwest::Method;
use serde::Deserialize;
use serde_json::{Value, json};

use super::twitch::{ChatModes, StreamChanges};
use super::{KICK, TWITCH, accounts, backend, error_parts, kick, twitch, user_error};

/// The colors of the announcements of Twitch.
const ANNOUNCEMENT_COLORS: [&str; 5] = ["primary", "blue", "green", "orange", "purple"];

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ChatCommand {
    Title {
        text: String,
    },
    Category {
        text: String,
    },
    Modes {
        modes: Value,
    },
    Shield {
        active: bool,
    },
    Clear,
    Announcement {
        color: String,
        text: String,
    },
    Pin {
        seconds: Option<Value>,
        text: String,
    },
    Ban {
        user: String,
        reason: Option<String>,
    },
    Timeout {
        user: String,
        seconds: i64,
        reason: Option<String>,
    },
    Unban {
        user: String,
    },
    Warn {
        user: String,
        reason: String,
    },
    Shoutout {
        channel: String,
    },
    Marker {
        note: Option<String>,
    },
    Commercial {
        length: i64,
    },
    Raid {
        channel: String,
    },
    Unraid,
    Vip {
        user: String,
        on: bool,
    },
    Mod {
        user: String,
        on: bool,
    },
    Clip,
    /// Read on the stream by the text to speech of Wavyn - APP, if the streamer lets the moderators.
    Say {
        text: String,
    },
}

/// A chat where the command runs: the platform and its channel.
pub struct CommandTarget {
    pub platform: &'static str,
    pub channel_id: String,
    /// The name of the channel in the address (for the links and to find users on Kick).
    pub login: String,
}

fn result(platform: &str, success: bool) -> Value {
    json!({ "platform": platform, "success": success })
}

fn done(platform: &str, message: impl Into<String>) -> Value {
    let mut value = result(platform, true);
    value["message"] = json!(message.into());
    value
}

fn failed(platform: &str, error: impl Into<String>, link: Option<String>) -> Value {
    let mut value = result(platform, false);
    value["error"] = json!(error.into());
    if let Some(link) = link {
        value["link"] = json!(link);
    }
    value
}

/// Kick only gives an address to its chat: there is done what its API doesn't let.
fn kick_chat(login: &str, what: &str) -> Value {
    failed(
        KICK,
        tr!(
            "desktop.commands.kickDoesntLetOtherAppsItsChat",
            what = what
        ),
        Some(kick::popout_chat_url(login)),
    )
}

async fn user_id(target: &CommandTarget, name: &str) -> anyhow::Result<String> {
    let found = if target.platform == TWITCH {
        twitch::get_user_id_by_login(name).await?
    } else {
        kick::get_user_id_by_name(&target.login, name).await
    };
    found.ok_or_else(|| user_error(404, tr!("desktop.commands.userWasNotFound", name = name)))
}

/// The category with that name, or else the first one found.
async fn find_category(platform: &str, name: &str) -> anyhow::Result<Value> {
    let found = if platform == TWITCH {
        twitch::search_categories(name).await?
    } else {
        kick::search_categories(name).await?
    };
    let lower = name.to_lowercase();
    found
        .iter()
        .find(|item| item["name"].as_str().unwrap_or_default().to_lowercase() == lower)
        .or_else(|| found.first())
        .cloned()
        .ok_or_else(|| user_error(404, tr!("desktop.commands.thereIsNoCategory", name = name)))
}

/// If the channel is the one of the account itself: only there Twitch and Kick let change the title and the category.
async fn is_own(target: &CommandTarget) -> anyhow::Result<bool> {
    Ok(accounts::account_id(target.platform).await? == target.channel_id)
}

/// Where to change them in a channel that isn't the own one.
fn stream_page(target: &CommandTarget) -> Value {
    if target.platform == TWITCH {
        failed(
            TWITCH,
            tr!("moderation.desktop.commands.twitchOnlyLetsTheChannelOwnerChange"),
            Some(twitch::stream_manager_url(&target.login)),
        )
    } else {
        failed(
            KICK,
            tr!("moderation.desktop.commands.kickOnlyLetsYouChangeTheTitle"),
            Some(kick::channel_url(&target.login)),
        )
    }
}

async fn update_stream(target: &CommandTarget, changes: StreamChanges) -> anyhow::Result<()> {
    if target.platform == KICK {
        kick::update_stream_info(&target.channel_id, &changes).await
    } else {
        twitch::update_stream_info(&target.channel_id, &changes).await
    }
}

/// `run`: the same in every chat of the command.
async fn run_on(target: &CommandTarget, command: &ChatCommand, run: &str) -> anyhow::Result<Value> {
    let platform = target.platform;
    let channel_id = target.channel_id.as_str();
    let login = target.login.as_str();
    let is_kick = platform == KICK;

    Ok(match command {
        ChatCommand::Say { text } => {
            // With the same id, two channels of the same streamer read it once
            let body =
                json!({ "platform": platform, "channelId": channel_id, "text": text, "id": run });
            backend::call(Method::POST, "/tts", Some(body)).await?;
            done(platform, tr!("desktop.commands.said"))
        }
        ChatCommand::Title { text } => {
            if !is_own(target).await? {
                return Ok(stream_page(target));
            }
            update_stream(
                target,
                StreamChanges {
                    title: Some(text.clone()),
                    ..Default::default()
                },
            )
            .await?;
            done(platform, tr!("desktop.commands.titleChanged"))
        }
        ChatCommand::Category { text } => {
            if !is_own(target).await? {
                return Ok(stream_page(target));
            }
            let category = find_category(platform, text).await?;
            update_stream(
                target,
                StreamChanges {
                    category_id: category["id"].as_str().map(String::from),
                    ..Default::default()
                },
            )
            .await?;
            let name = category["name"].as_str().unwrap_or_default();
            let mut value = done(
                platform,
                tr!("moderation.desktop.commands.category", name = name),
            );
            value["category"] = json!(name);
            value
        }
        ChatCommand::Modes { modes } => {
            if is_kick {
                return Ok(kick_chat(login, tr!("desktop.commands.changeTheChatModes")));
            }
            let modes: ChatModes = twitch::read_modes(modes)?;
            twitch::update_chat_modes(channel_id, &modes).await?;
            done(platform, tr!("desktop.commands.chatModeChanged"))
        }
        ChatCommand::Shield { active } => {
            if is_kick {
                return Ok(kick_chat(login, tr!("desktop.commands.turnOnShieldMode")));
            }
            twitch::set_shield_mode(channel_id, *active).await?;
            done(
                platform,
                if *active {
                    tr!("desktop.commands.shieldOn")
                } else {
                    tr!("desktop.commands.shieldOff")
                }
                .to_string(),
            )
        }
        ChatCommand::Clear => {
            if is_kick {
                return Ok(kick_chat(login, tr!("desktop.commands.clearTheChat")));
            }
            twitch::clear_chat(channel_id).await?;
            done(platform, tr!("desktop.commands.chatCleared"))
        }
        ChatCommand::Announcement { color, text } => {
            // Kick has no announcements: it goes as a message.
            if is_kick {
                kick::send_message(channel_id, text, None).await?;
                return Ok(done(
                    platform,
                    tr!("desktop.commands.kickHasNoAnnouncementsItWasSent"),
                ));
            }
            if !ANNOUNCEMENT_COLORS.contains(&color.as_str()) {
                return Err(user_error(
                    400,
                    tr!("desktop.commands.thatAnnouncementColorDoesntExist"),
                ));
            }
            twitch::send_announcement(channel_id, text, color).await?;
            done(platform, tr!("desktop.commands.announcementSent"))
        }
        ChatCommand::Pin { seconds, text } => {
            if is_kick {
                return Ok(kick_chat(login, tr!("desktop.commands.pinMessages")));
            }
            // Before sending anything: with a duration that isn't valid, the message would go out without being pinned.
            let duration = twitch::pin_duration(seconds.as_ref())?;
            let message_id = twitch::send_message(channel_id, text, None).await?;
            twitch::pin_message(channel_id, &message_id, duration).await?;
            done(platform, tr!("desktop.commands.messageSentAndPinned"))
        }
        ChatCommand::Warn { user, reason } => {
            if is_kick {
                return Ok(kick_chat(
                    login,
                    tr!("moderation.desktop.commands.warnUsers"),
                ));
            }
            let id = user_id(target, user).await?;
            twitch::warn_user(channel_id, &id, reason).await?;
            done(platform, tr!("desktop.commands.warningSentTo", user = user))
        }
        ChatCommand::Shoutout { channel } => {
            if is_kick {
                return Ok(kick_chat(
                    login,
                    tr!("moderation.desktop.commands.shoutOutOtherChannels"),
                ));
            }
            let id = user_id(target, channel).await?;
            twitch::shoutout(channel_id, &id).await?;
            done(
                platform,
                tr!("desktop.commands.shoutoutToSent", channel = channel),
            )
        }
        ChatCommand::Clip => {
            if is_kick {
                return Ok(kick_chat(
                    login,
                    tr!("moderation.desktop.commands.createClips"),
                ));
            }
            let link = twitch::create_clip(channel_id).await?;
            // The clip exists, even if its address can't be sent
            let message = match twitch::send_message(channel_id, &link, None).await {
                Ok(_) => tr!("desktop.commands.clipCreated"),
                Err(_) => tr!("desktop.commands.clipNotSent"),
            };
            let mut value = done(platform, message);
            value["link"] = json!(link);
            value
        }
        ChatCommand::Commercial { length } if is_kick => {
            // Kick only lets the owner of the channel, with its own account.
            if !is_own(target).await? {
                return Ok(failed(
                    platform,
                    tr!("moderation.desktop.commands.kickOnlyLetsTheChannelOwnerStart"),
                    None,
                ));
            }
            let message = match kick::start_ad_break(*length).await? {
                Some(left) => tr!(
                    "desktop.commands.sAdBreakLeft",
                    length = length,
                    left = left
                ),
                None => tr!("desktop.commands.sAdBreak", length = length),
            };
            done(platform, message)
        }
        ChatCommand::Marker { .. }
        | ChatCommand::Commercial { .. }
        | ChatCommand::Raid { .. }
        | ChatCommand::Unraid
        | ChatCommand::Vip { .. }
        | ChatCommand::Mod { .. } => {
            if is_kick {
                return Ok(kick_chat(login, tr!("moderation.desktop.commands.doThat")));
            }
            // Twitch only lets the owner of the channel (and the markers, breaks and raids its editors, in its manager).
            if !is_own(target).await? {
                let manager = matches!(
                    command,
                    ChatCommand::Marker { .. }
                        | ChatCommand::Commercial { .. }
                        | ChatCommand::Raid { .. }
                        | ChatCommand::Unraid
                );
                return Ok(if manager {
                    failed(
                        platform,
                        tr!("moderation.desktop.commands.twitchOnlyLetsTheChannelOwnerDo2"),
                        Some(twitch::stream_manager_url(login)),
                    )
                } else {
                    failed(
                        platform,
                        tr!("moderation.desktop.commands.twitchOnlyLetsTheChannelOwnerDo"),
                        None,
                    )
                });
            }
            done(platform, run_own_twitch(target, command).await?)
        }
        ChatCommand::Ban { user, reason } => {
            let id = user_id(target, user).await?;
            if is_kick {
                kick::ban_user(channel_id, &id, None, reason.as_deref()).await?;
            } else {
                twitch::ban_user(channel_id, &id, None, reason.as_deref()).await?;
            }
            done(platform, tr!("desktop.commands.banned", user = user))
        }
        ChatCommand::Timeout {
            user,
            seconds,
            reason,
        } => {
            let id = user_id(target, user).await?;
            if is_kick {
                // Kick counts in minutes, from 1 to 7 days.
                kick::ban_user(channel_id, &id, Some(*seconds), reason.as_deref()).await?;
            } else {
                twitch::ban_user(channel_id, &id, Some(*seconds), reason.as_deref()).await?;
            }
            done(platform, tr!("desktop.commands.timedOut", user = user))
        }
        ChatCommand::Unban { user } => {
            let id = user_id(target, user).await?;
            if is_kick {
                kick::unban_user(channel_id, &id).await?;
            } else {
                twitch::unban_user(channel_id, &id).await?;
            }
            done(
                platform,
                tr!("desktop.commands.sSanctionRemoved", user = user),
            )
        }
    })
}

/// What on Twitch only the owner of the channel can do: the message if it went well.
async fn run_own_twitch(target: &CommandTarget, command: &ChatCommand) -> anyhow::Result<String> {
    let channel_id = target.channel_id.as_str();
    Ok(match command {
        ChatCommand::Marker { note } => {
            twitch::create_marker(channel_id, note.as_deref()).await?;
            tr!("desktop.commands.markerCreated").into()
        }
        ChatCommand::Commercial { length } => {
            twitch::start_commercial(channel_id, *length).await?;
            tr!("desktop.commands.sAdBreak", length = length)
        }
        ChatCommand::Raid { channel } => {
            twitch::start_raid(channel_id, &user_id(target, channel).await?).await?;
            tr!(
                "desktop.commands.raidToReadyItStartsIn90",
                channel = channel
            )
        }
        ChatCommand::Unraid => {
            twitch::cancel_raid(channel_id).await?;
            tr!("desktop.commands.raidCanceled").into()
        }
        ChatCommand::Vip { user, on } => {
            twitch::set_vip(channel_id, &user_id(target, user).await?, *on).await?;
            if *on {
                tr!("desktop.commands.vipOn", user = user)
            } else {
                tr!("desktop.commands.vipOff", user = user)
            }
        }
        ChatCommand::Mod { user, on } => {
            twitch::set_moderator(channel_id, &user_id(target, user).await?, *on).await?;
            if *on {
                tr!("desktop.commands.modOn", user = user)
            } else {
                tr!("desktop.commands.modOff", user = user)
            }
        }
        _ => {
            return Err(user_error(
                400,
                tr!("moderation.desktop.commands.thatCommandIsNotOneOfThe"),
            ));
        }
    })
}

/// Tells the owner of each channel what has been done in it, to see it in the Multi Chat of Wavyn - APP. `text`, the
/// command as it was written. Only what went well: the rest hasn't changed anything in the channel.
fn share(targets: &[CommandTarget], results: &[Value], run: &str, text: &str) {
    for body in shared(targets, results, run, text) {
        tokio::spawn(async move {
            if let Err(e) = backend::call(Method::POST, "/commands", Some(body)).await {
                tracing::warn!("[Comandos] No se pudo avisar al dueño del canal: {e:#}");
            }
        });
    }
}

fn shared(targets: &[CommandTarget], results: &[Value], run: &str, text: &str) -> Vec<Value> {
    targets
        .iter()
        .zip(results)
        .filter(|(_, result)| result["success"] == true)
        .map(|(target, result)| {
            let mut body = json!({
                "platform": target.platform,
                "channelId": target.channel_id,
                "id": run,
                "text": text,
            });
            for key in ["category", "link"] {
                if let Some(value) = result.get(key) {
                    body[key] = value.clone();
                }
            }
            body
        })
        .collect()
}

/// Runs the command in each chat: the result of each one. `text`, as it was written.
pub async fn run_command(
    targets: &[CommandTarget],
    command: &ChatCommand,
    text: Option<&str>,
) -> Vec<Value> {
    let run = uuid::Uuid::new_v4().to_string();
    let run = run.as_str();
    let runs = targets.iter().map(|target| async move {
        match run_on(target, command, run).await {
            Ok(value) => value,
            Err(e) => {
                let (status, message) = error_parts(&e);
                if status == 500 {
                    tracing::error!("[Comandos] {}: {e:#}", target.platform);
                }
                failed(
                    target.platform,
                    if status == 500 {
                        tr!("moderation.desktop.commands.anUnexpectedErrorHasOccurred").to_string()
                    } else {
                        message
                    },
                    None,
                )
            }
        }
    });
    let results = futures_util::future::join_all(runs).await;
    if let Some(text) = text.filter(|text| text.starts_with('/')) {
        share(targets, &results, run, text);
    }
    results
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn commands_of_the_page() {
        let command: ChatCommand =
            serde_json::from_value(json!({ "kind": "timeout", "user": "x", "seconds": 600 }))
                .unwrap();
        assert!(matches!(
            command,
            ChatCommand::Timeout {
                seconds: 600,
                reason: None,
                ..
            }
        ));
        let command: ChatCommand =
            serde_json::from_value(json!({ "kind": "say", "text": "hola" })).unwrap();
        assert!(matches!(command, ChatCommand::Say { .. }));
        let command: ChatCommand = serde_json::from_value(json!({ "kind": "clear" })).unwrap();
        assert!(matches!(command, ChatCommand::Clear));
        let command: ChatCommand =
            serde_json::from_value(json!({ "kind": "modes", "modes": { "slow": 30 } })).unwrap();
        assert!(matches!(command, ChatCommand::Modes { .. }));
        assert!(serde_json::from_value::<ChatCommand>(json!({ "kind": "nada" })).is_err());
    }

    #[test]
    fn the_owner_knows_what_went_well() {
        let target = |platform| CommandTarget {
            platform,
            channel_id: "1".into(),
            login: "canal".into(),
        };
        let mut category = done(TWITCH, "x");
        category["category"] = json!("Just Chatting");
        assert_eq!(
            shared(
                &[target(TWITCH), target(KICK)],
                &[category, failed(KICK, "no", None)],
                "run",
                "/category just"
            ),
            [
                json!({ "platform": "twitch", "channelId": "1", "id": "run", "text": "/category just", "category": "Just Chatting" })
            ]
        );
    }

    #[test]
    fn kick_links() {
        let value = kick_chat("canal", "vaciar el chat");
        assert_eq!(value["success"], false);
        assert_eq!(value["link"], "https://kick.com/popout/canal/chat");
    }
}
