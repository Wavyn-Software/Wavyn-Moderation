// src/.server/commands.ts

import { HttpError } from "@/.server/http";
import * as Kick from "@/.server/kick";
import { getCredentials } from "@/.server/tokens";
import * as Twitch from "@/.server/twitch";
import type { ChatCommand, CommandResult } from "@/shared/ChatCommands";
import { MAX_FOLLOWER_MINUTES, SLOW_SECONDS } from "@/shared/ChatModes";
import { Platform } from "@/shared/Platform";

/** Un chat donde se ejecuta el comando: la plataforma y su canal. */
export interface CommandTarget {
    platform: Platform.Twitch | Platform.Kick;
    channelId: string;
    /** El nombre del canal en la dirección (para los enlaces y buscar usuarios en Kick). */
    login: string;
}

/** Kick solo da una dirección a su chat: ahí se hace lo que su API no deja. */
function kickChat(login: string, what: string): CommandResult {
    return {
        platform: Platform.Kick,
        success: false,
        error: `Kick no deja ${what} desde otras aplicaciones: se abre su chat.`,
        link: Kick.popoutChatUrl(login)
    };
}

async function userId(userId: string, target: CommandTarget, name: string): Promise<string> {
    const found =
        target.platform === Platform.Twitch
            ? await Twitch.getUserIdByLogin(userId, name)
            : await Kick.getUserIdByName(target.login, name);

    if (!found) throw new HttpError(404, `No se ha encontrado al usuario ${name}.`);

    return found;
}

/** La categoría con ese nombre, o si no la primera que se encuentra. */
async function findCategory(userId: string, platform: CommandTarget["platform"], name: string) {
    const found =
        platform === Platform.Twitch ? await Twitch.searchCategories(userId, name) : await Kick.searchCategories(userId, name);
    const category = found.find(item => item.name.toLowerCase() === name.toLowerCase()) ?? found[0];

    if (!category) throw new HttpError(404, `No hay ninguna categoría «${name}».`);

    return category;
}

/** Si el canal es el de la propia cuenta: solo ahí dejan Twitch y Kick cambiar el título y la categoría. */
async function isOwn(userId: string, { platform, channelId }: CommandTarget) {
    return (await getCredentials(userId, platform)).accountId === channelId;
}

/** Donde cambiarlos en un canal que no es el propio. */
function streamPage(target: CommandTarget): CommandResult {
    const twitch = target.platform === Platform.Twitch;

    return {
        platform: target.platform,
        success: false,
        error: twitch
            ? "Twitch solo deja cambiar el título y la categoría al dueño del canal desde otras aplicaciones: se abre su gestor del directo."
            : "Kick solo deja cambiar el título y la categoría del canal propio desde otras aplicaciones: se abre el canal.",
        link: twitch ? Twitch.streamManagerUrl(target.login) : Kick.channelUrl(target.login)
    };
}

async function runOn(user: string, target: CommandTarget, command: ChatCommand): Promise<CommandResult> {
    const { platform, channelId, login } = target;
    const kick = platform === Platform.Kick;
    const done = (message: string): CommandResult => ({ platform, success: true, message });

    switch (command.kind) {
        case "title":
        case "category": {
            if (!(await isOwn(user, target))) return streamPage(target);

            const update = kick ? Kick.updateStreamInfo : Twitch.updateStreamInfo;

            if (command.kind === "title") {
                await update(user, channelId, { title: command.text });
                return done("Título cambiado.");
            }

            const category = await findCategory(user, platform, command.text);
            await update(user, channelId, { categoryId: category.id });
            return done(`Categoría: ${category.name}.`);
        }

        case "modes": {
            if (kick) return kickChat(login, "cambiar los modos del chat");

            const { slow, followers } = command.modes;
            if (typeof slow === "number" && (slow < SLOW_SECONDS.min || slow > SLOW_SECONDS.max)) {
                throw new HttpError(400, `El modo lento debe estar entre ${SLOW_SECONDS.min} y ${SLOW_SECONDS.max} segundos.`);
            }
            if (typeof followers === "number" && followers > MAX_FOLLOWER_MINUTES) {
                throw new HttpError(400, "El tiempo de seguidor no puede pasar de 3 meses.");
            }

            await Twitch.updateChatModes(user, channelId, command.modes);
            return done("Modo del chat cambiado.");
        }

        case "shield":
            if (kick) return kickChat(login, "activar el modo escudo");
            await Twitch.setShieldMode(user, channelId, command.active);
            return done(`Modo escudo ${command.active ? "activado" : "desactivado"}.`);

        case "clear":
            if (kick) return kickChat(login, "vaciar el chat");
            await Twitch.clearChat(user, channelId);
            return done("Chat vaciado.");

        case "announcement":
            // Kick no tiene anuncios: va como mensaje.
            if (kick) {
                await Kick.sendMessage(user, channelId, command.text);
                return done("Kick no tiene anuncios: se ha enviado como mensaje.");
            }
            await Twitch.sendAnnouncement(user, channelId, command.text, command.color);
            return done("Anuncio enviado.");

        case "pin": {
            if (kick) return kickChat(login, "fijar mensajes");
            // Antes de enviar nada: con una duración que no vale, el mensaje saldría sin fijarse.
            const duration = Twitch.pinDuration(command.seconds);
            const messageId = await Twitch.sendMessage(user, channelId, command.text);
            await Twitch.pinMessage(user, channelId, messageId, duration);
            return done("Mensaje enviado y fijado.");
        }

        case "warn": {
            if (kick) return kickChat(login, "advertir a usuarios");
            const id = await userId(user, target, command.user);
            await Twitch.warnUser(user, channelId, id, command.reason);
            return done(`Advertencia enviada a ${command.user}.`);
        }

        case "shoutout": {
            if (kick) return kickChat(login, "recomendar otros canales");
            const id = await userId(user, target, command.channel);
            await Twitch.shoutout(user, channelId, id);
            return done(`Recomendación de ${command.channel} enviada.`);
        }

        case "clip": {
            if (kick) return kickChat(login, "crear clips");
            return { ...done("Clip creado."), link: await Twitch.createClip(user, channelId) };
        }

        case "marker":
        case "commercial":
        case "raid":
        case "unraid":
        case "vip":
        case "mod": {
            if (kick) return kickChat(login, "hacerlo");
            // Twitch solo los deja al dueño del canal (y los marcadores, pausas y raids a sus editores, en su gestor).
            if (!(await isOwn(user, target))) {
                const manager = ["marker", "commercial", "raid", "unraid"].includes(command.kind);
                return {
                    platform,
                    success: false,
                    error: manager
                        ? "Twitch solo deja hacerlo al dueño del canal desde otras aplicaciones: se abre su gestor del directo."
                        : "Twitch solo deja hacerlo al dueño del canal.",
                    link: manager ? Twitch.streamManagerUrl(login) : undefined
                };
            }
            return done(await runOwnTwitch(user, target, command));
        }

        case "ban": {
            const id = await userId(user, target, command.user);
            await (kick ? Kick : Twitch).banUser(user, channelId, id, undefined, command.reason);
            return done(`${command.user} baneado.`);
        }

        case "timeout": {
            const id = await userId(user, target, command.user);
            // Kick cuenta en minutos, de 1 a 7 días.
            const seconds = kick ? Math.min(Math.max(Math.ceil(command.seconds / 60), 1), 10_080) * 60 : command.seconds;
            await (kick ? Kick : Twitch).banUser(user, channelId, id, seconds, command.reason);
            return done(`Timeout a ${command.user}.`);
        }

        case "unban": {
            const id = await userId(user, target, command.user);
            await (kick ? Kick : Twitch).unbanUser(user, channelId, id);
            return done(`Sanción de ${command.user} quitada.`);
        }
    }
}

/** Lo que en Twitch solo puede hacer el dueño del canal: el mensaje si ha ido bien. */
async function runOwnTwitch(user: string, target: CommandTarget, command: ChatCommand): Promise<string> {
    const { channelId } = target;

    switch (command.kind) {
        case "marker":
            await Twitch.createMarker(user, channelId, command.note);
            return "Marcador creado.";
        case "commercial":
            await Twitch.startCommercial(user, channelId, command.length);
            return `Pausa publicitaria de ${command.length} s.`;
        case "raid":
            await Twitch.startRaid(user, channelId, await userId(user, target, command.channel));
            return `Raid a ${command.channel} preparada: sale en 90 s o al confirmarla en Twitch.`;
        case "unraid":
            await Twitch.cancelRaid(user, channelId);
            return "Raid cancelada.";
        case "vip":
            await Twitch.setVip(user, channelId, await userId(user, target, command.user), command.on);
            return command.on ? `${command.user} ahora es VIP.` : `${command.user} ya no es VIP.`;
        case "mod":
            await Twitch.setModerator(user, channelId, await userId(user, target, command.user), command.on);
            return command.on ? `${command.user} ahora es moderador.` : `${command.user} ya no es moderador.`;
        default:
            throw new HttpError(400, "Ese comando no es de los del dueño del canal.");
    }
}

/** Ejecuta el comando en cada chat: el resultado de cada uno. */
export function runCommand(user: string, targets: CommandTarget[], command: ChatCommand): Promise<CommandResult[]> {
    return Promise.all(
        targets.map(target =>
            runOn(user, target, command).catch((error: unknown): CommandResult => {
                if (!(error instanceof HttpError)) console.error(`[Comandos] ${target.platform}:`, error);

                return {
                    platform: target.platform,
                    success: false,
                    error: error instanceof HttpError ? error.message : "Ha ocurrido un error inesperado."
                };
            })
        )
    );
}
