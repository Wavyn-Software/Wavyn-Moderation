//! The commands of the chat field (/title, /slow 30, /ban...) in the chats chosen (src/.server/commands.ts of the web).
//! The page parses the text (src/shared/ChatCommands.ts) and sends the command already read.

use serde::Deserialize;
use serde_json::{Value, json};

use super::twitch::{ChatModes, StreamChanges};
use super::{KICK, TWITCH, accounts, error_parts, kick, twitch, user_error};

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
        format!("Kick no deja {what} desde otras aplicaciones: se abre su chat."),
        Some(kick::popout_chat_url(login)),
    )
}

async fn user_id(target: &CommandTarget, name: &str) -> anyhow::Result<String> {
    let found = if target.platform == TWITCH {
        twitch::get_user_id_by_login(name).await?
    } else {
        kick::get_user_id_by_name(&target.login, name).await
    };
    found.ok_or_else(|| user_error(404, format!("No se ha encontrado al usuario {name}.")))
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
        .ok_or_else(|| user_error(404, format!("No hay ninguna categoría «{name}».")))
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
            "Twitch solo deja cambiar el título y la categoría al dueño del canal desde otras aplicaciones: se abre su gestor del directo.",
            Some(twitch::stream_manager_url(&target.login)),
        )
    } else {
        failed(
            KICK,
            "Kick solo deja cambiar el título y la categoría del canal propio desde otras aplicaciones: se abre el canal.",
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

async fn run_on(target: &CommandTarget, command: &ChatCommand) -> anyhow::Result<Value> {
    let platform = target.platform;
    let channel_id = target.channel_id.as_str();
    let login = target.login.as_str();
    let is_kick = platform == KICK;

    Ok(match command {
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
            done(platform, "Título cambiado.")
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
            done(
                platform,
                format!(
                    "Categoría: {}.",
                    category["name"].as_str().unwrap_or_default()
                ),
            )
        }
        ChatCommand::Modes { modes } => {
            if is_kick {
                return Ok(kick_chat(login, "cambiar los modos del chat"));
            }
            let modes: ChatModes = twitch::read_modes(modes)?;
            twitch::update_chat_modes(channel_id, &modes).await?;
            done(platform, "Modo del chat cambiado.")
        }
        ChatCommand::Shield { active } => {
            if is_kick {
                return Ok(kick_chat(login, "activar el modo escudo"));
            }
            twitch::set_shield_mode(channel_id, *active).await?;
            done(
                platform,
                format!(
                    "Modo escudo {}.",
                    if *active { "activado" } else { "desactivado" }
                ),
            )
        }
        ChatCommand::Clear => {
            if is_kick {
                return Ok(kick_chat(login, "vaciar el chat"));
            }
            twitch::clear_chat(channel_id).await?;
            done(platform, "Chat vaciado.")
        }
        ChatCommand::Announcement { color, text } => {
            // Kick has no announcements: it goes as a message.
            if is_kick {
                kick::send_message(channel_id, text, None).await?;
                return Ok(done(
                    platform,
                    "Kick no tiene anuncios: se ha enviado como mensaje.",
                ));
            }
            if !ANNOUNCEMENT_COLORS.contains(&color.as_str()) {
                return Err(user_error(400, "Ese color de anuncio no existe."));
            }
            twitch::send_announcement(channel_id, text, color).await?;
            done(platform, "Anuncio enviado.")
        }
        ChatCommand::Pin { seconds, text } => {
            if is_kick {
                return Ok(kick_chat(login, "fijar mensajes"));
            }
            // Before sending anything: with a duration that isn't valid, the message would go out without being pinned.
            let duration = twitch::pin_duration(seconds.as_ref())?;
            let message_id = twitch::send_message(channel_id, text, None).await?;
            twitch::pin_message(channel_id, &message_id, duration).await?;
            done(platform, "Mensaje enviado y fijado.")
        }
        ChatCommand::Warn { user, reason } => {
            if is_kick {
                return Ok(kick_chat(login, "advertir a usuarios"));
            }
            let id = user_id(target, user).await?;
            twitch::warn_user(channel_id, &id, reason).await?;
            done(platform, format!("Advertencia enviada a {user}."))
        }
        ChatCommand::Shoutout { channel } => {
            if is_kick {
                return Ok(kick_chat(login, "recomendar otros canales"));
            }
            let id = user_id(target, channel).await?;
            twitch::shoutout(channel_id, &id).await?;
            done(platform, format!("Recomendación de {channel} enviada."))
        }
        ChatCommand::Clip => {
            if is_kick {
                return Ok(kick_chat(login, "crear clips"));
            }
            let mut value = done(platform, "Clip creado.");
            value["link"] = json!(twitch::create_clip(channel_id).await?);
            value
        }
        ChatCommand::Commercial { length } if is_kick => {
            // Kick only lets the owner of the channel, with its own account.
            if !is_own(target).await? {
                return Ok(failed(
                    platform,
                    "Kick solo deja lanzar pausas publicitarias al dueño del canal.",
                    None,
                ));
            }
            let message = match kick::start_ad_break(*length).await? {
                Some(left) => format!("Pausa publicitaria de {length} s. Quedan {left}."),
                None => format!("Pausa publicitaria de {length} s."),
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
                return Ok(kick_chat(login, "hacerlo"));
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
                        "Twitch solo deja hacerlo al dueño del canal desde otras aplicaciones: se abre su gestor del directo.",
                        Some(twitch::stream_manager_url(login)),
                    )
                } else {
                    failed(
                        platform,
                        "Twitch solo deja hacerlo al dueño del canal.",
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
            done(platform, format!("{user} baneado."))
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
            done(platform, format!("Timeout a {user}."))
        }
        ChatCommand::Unban { user } => {
            let id = user_id(target, user).await?;
            if is_kick {
                kick::unban_user(channel_id, &id).await?;
            } else {
                twitch::unban_user(channel_id, &id).await?;
            }
            done(platform, format!("Sanción de {user} quitada."))
        }
    })
}

/// What on Twitch only the owner of the channel can do: the message if it went well.
async fn run_own_twitch(target: &CommandTarget, command: &ChatCommand) -> anyhow::Result<String> {
    let channel_id = target.channel_id.as_str();
    Ok(match command {
        ChatCommand::Marker { note } => {
            twitch::create_marker(channel_id, note.as_deref()).await?;
            "Marcador creado.".into()
        }
        ChatCommand::Commercial { length } => {
            twitch::start_commercial(channel_id, *length).await?;
            format!("Pausa publicitaria de {length} s.")
        }
        ChatCommand::Raid { channel } => {
            twitch::start_raid(channel_id, &user_id(target, channel).await?).await?;
            format!("Raid a {channel} preparada: sale en 90 s o al confirmarla en Twitch.")
        }
        ChatCommand::Unraid => {
            twitch::cancel_raid(channel_id).await?;
            "Raid cancelada.".into()
        }
        ChatCommand::Vip { user, on } => {
            twitch::set_vip(channel_id, &user_id(target, user).await?, *on).await?;
            if *on {
                format!("{user} ahora es VIP.")
            } else {
                format!("{user} ya no es VIP.")
            }
        }
        ChatCommand::Mod { user, on } => {
            twitch::set_moderator(channel_id, &user_id(target, user).await?, *on).await?;
            if *on {
                format!("{user} ahora es moderador.")
            } else {
                format!("{user} ya no es moderador.")
            }
        }
        _ => {
            return Err(user_error(
                400,
                "Ese comando no es de los del dueño del canal.",
            ));
        }
    })
}

/// Runs the command in each chat: the result of each one.
pub async fn run_command(targets: &[CommandTarget], command: &ChatCommand) -> Vec<Value> {
    let runs = targets.iter().map(|target| async move {
        match run_on(target, command).await {
            Ok(value) => value,
            Err(e) => {
                let (status, message) = error_parts(&e);
                if status == 500 {
                    tracing::error!("[Comandos] {}: {e:#}", target.platform);
                }
                failed(
                    target.platform,
                    if status == 500 {
                        "Ha ocurrido un error inesperado.".to_string()
                    } else {
                        message
                    },
                    None,
                )
            }
        }
    });
    futures_util::future::join_all(runs).await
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
        let command: ChatCommand = serde_json::from_value(json!({ "kind": "clear" })).unwrap();
        assert!(matches!(command, ChatCommand::Clear));
        let command: ChatCommand =
            serde_json::from_value(json!({ "kind": "modes", "modes": { "slow": 30 } })).unwrap();
        assert!(matches!(command, ChatCommand::Modes { .. }));
        assert!(serde_json::from_value::<ChatCommand>(json!({ "kind": "nada" })).is_err());
    }

    #[test]
    fn kick_links() {
        let value = kick_chat("canal", "vaciar el chat");
        assert_eq!(value["success"], false);
        assert_eq!(value["link"], "https://kick.com/popout/canal/chat");
    }
}
