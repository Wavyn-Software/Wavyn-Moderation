// src/lib/chat/twitch.ts

import ServicesConfig from "@/config/services";
import { ApiError, apiRequest } from "@/lib/api";
import { describeSanction } from "@/lib/chat/activity";
import { type AutoModHandlers, type ChatHandlers, type Disconnect, openSocket } from "@/lib/chat/connection";
import type { ChatFragments } from "@/lib/chat/fragments";
import type { ChatEvent, ChatMessage } from "@/shared/ChatMessage";
import { Platform } from "@/shared/Platform";
import type { Channel } from "@/shared/Profile";

type Tags = Record<string, string>;

export interface IrcMessage {
    tags: Tags;
    command: string;
    params: string[];
}

const TAG_ESCAPES: Record<string, string> = { ":": ";", s: " ", r: "\r", n: "\n", "\\": "\\" };

const unescapeTag = (value: string) => value.replace(/\\(.?)/g, (_, char: string) => TAG_ESCAPES[char] ?? char);

/** `@tags :origen COMANDO parámetros :último parámetro con espacios` */
export function parseIrc(line: string): IrcMessage {
    let rest = line;
    const tags: Tags = {};

    const take = () => {
        const space = rest.indexOf(" ");
        const part = space < 0 ? rest : rest.slice(0, space);
        rest = space < 0 ? "" : rest.slice(space + 1);
        return part;
    };

    if (rest.startsWith("@")) {
        for (const tag of take().slice(1).split(";")) {
            const equals = tag.indexOf("=");
            if (equals > 0) tags[tag.slice(0, equals)] = unescapeTag(tag.slice(equals + 1));
        }
    }

    if (rest.startsWith(":")) take();

    const command = take();
    const params: string[] = [];

    while (rest) {
        if (rest.startsWith(":")) {
            params.push(rest.slice(1));
            break;
        }
        params.push(take());
    }

    return { tags, command, params };
}

/** El texto con los emotes de Twitch. Sus posiciones cuentan caracteres Unicode, no unidades UTF-16. */
export function parseEmotes(text: string, emotes: string): ChatFragments {
    const characters = Array.from(text);
    const ranges = emotes
        .split("/")
        .flatMap(emote => {
            const [id, positions = ""] = emote.split(":");
            return positions
                .split(",")
                .filter(Boolean)
                .map(position => {
                    const [start, end] = position.split("-").map(Number);
                    return { id, start, end };
                });
        })
        .sort((a, b) => a.start - b.start);

    const fragments: ChatFragments = [];
    let last = 0;

    for (const { id, start, end } of ranges) {
        if (start > last) fragments.push({ type: "text", text: characters.slice(last, start).join("") });

        fragments.push({
            type: "emote",
            id,
            text: characters.slice(start, end + 1).join(""),
            imageUrl: `${ServicesConfig.twitch.emotes}/${id}/default/dark/3.0`
        });
        last = end + 1;
    }

    if (last < characters.length) fragments.push({ type: "text", text: characters.slice(last).join("") });

    return fragments;
}

const number = (value: string | undefined) => Number(value) || 0;
const plural = (count: number, one: string, many: string) => `${count.toLocaleString("es-ES")} ${count === 1 ? one : many}`;

function tier(plan: string | undefined) {
    if (plan === "Prime") return "Prime";

    return `nivel ${plan === "3000" ? 3 : plan === "2000" ? 2 : 1}`;
}

/** El aviso de un USERNOTICE (suscripciones, regalos, raids, anuncios). */
export function describeNotice(tags: Tags): ChatEvent {
    const name = tags["display-name"] || tags.login || "Anónimo";
    const plan = tier(tags["msg-param-sub-plan"]);

    switch (tags["msg-id"]) {
        case "sub":
            return { kind: "subscription", text: `${name} se ha suscrito con ${plan}` };
        case "resub": {
            const months = number(tags["msg-param-cumulative-months"]);
            return { kind: "resubscription", text: `${name} ha renovado con ${plan}. ¡Lleva ${plural(months, "mes", "meses")}!` };
        }
        case "subgift": {
            const recipient = tags["msg-param-recipient-display-name"] || tags["msg-param-recipient-user-name"];
            return { kind: "gift", text: `${name} ha regalado una suscripción de ${plan} a ${recipient}`, amount: 1 };
        }
        case "submysterygift": {
            const count = number(tags["msg-param-mass-gift-count"]);
            return {
                kind: "community-gift",
                text: `${name} ha regalado ${plural(count, "suscripción", "suscripciones")} de ${plan} a la comunidad`,
                amount: count
            };
        }
        case "raid": {
            const viewers = number(tags["msg-param-viewerCount"]);
            return {
                kind: "raid",
                text: `${tags["msg-param-displayName"] || name} ha hecho un raid con ${plural(viewers, "espectador", "espectadores")}`,
                amount: viewers
            };
        }
        case "announcement":
            return { kind: "announcement", text: `Anuncio de ${name}` };
        default:
            return { kind: "other", text: tags["system-msg"] || `Aviso de ${name}` };
    }
}

/** Los canales de un chat compartido: los datos de los demás se piden una vez por canal. */
const sources = new Map<string, NonNullable<ChatMessage["source"]>>();

export const toSource = ({ id, login, name, avatarUrl }: Channel) => ({
    id,
    login,
    displayName: name,
    profileImageUrl: avatarUrl
});

/** Twitch solo dice de qué canal es cada mensaje, también los del propio, durante un chat compartido. */
function getSource(tags: Tags): ChatMessage["source"] {
    const id = tags["source-room-id"];
    if (!id) return undefined;

    const known = sources.get(id);
    if (known) return known;

    const unknown = { id, login: "", displayName: "otro canal" };
    sources.set(id, unknown);

    void apiRequest<Channel | null>(`/api/twitch/users?id=${id}`)
        .then(channel => {
            if (channel) sources.set(id, toSource(channel));
        })
        .catch(error => console.warn("[Twitch] No se pudo obtener el canal de origen:", error));

    return unknown;
}

export function toMessage({ tags, params }: IrcMessage, badges: Record<string, string>): ChatMessage {
    // "/me hace algo" llega como \u0001ACTION hace algo\u0001.
    const text = (params[1] ?? "").replace(/^\u0001ACTION (.*)\u0001$/, "$1");
    const name = tags["display-name"] || tags.login || "Anónimo";
    const badgeIds = (tags.badges ?? "").split(",").filter(Boolean);
    const bits = number(tags.bits);

    const message: ChatMessage = {
        id: tags.id,
        platform: Platform.Twitch,
        user: {
            id: tags["user-id"],
            username: tags.login || name.toLowerCase(),
            displayName: name,
            color: tags.color || undefined
        },
        timestamp: number(tags["tmi-sent-ts"]) || Date.now(),
        badges: badgeIds.map(id => ({ id, imageUrl: badges[id] })),
        isModerator: tags.mod === "1",
        isBroadcaster: badgeIds.some(id => id.startsWith("broadcaster/")),
        source: getSource(tags),
        fragments: parseEmotes(text, tags.emotes ?? "")
    };

    if (bits > 0) message.event = { kind: "bits", text: `${name} ha enviado ${plural(bits, "bit", "bits")}`, amount: bits };
    // Solo llegan por el chat los canjes de recompensas que piden un texto. No dice de cuál es.
    else if (tags["custom-reward-id"]) message.event = { kind: "redemption", text: `${name} ha reclamado una recompensa` };

    return message;
}

/** Chat de un canal de Twitch: se lee sin cuenta (IRC anónimo), directamente desde el navegador. */
export function connectTwitchChat(channel: Channel, handlers: ChatHandlers): Disconnect {
    let badges: Record<string, string> = {};
    /** Regalos a la comunidad ya anunciados: después llega un aviso por cada persona, que no se repite. */
    const communityGifts = new Set<string>();

    if (channel.avatarUrl) sources.set(channel.id, toSource(channel));

    void apiRequest<Record<string, string>>(`/api/twitch/badges?channelId=${channel.id}`)
        .then(result => {
            badges = result;
        })
        .catch(error => console.warn("[Twitch] No se pudieron cargar las insignias:", error));

    handlers.onStatus({ state: "connecting" });

    function handle(message: IrcMessage, socket: WebSocket) {
        const { tags, command, params } = message;

        switch (command) {
            case "PING":
                socket.send(`PONG :${params[0] ?? ""}`);
                break;
            case "RECONNECT":
                socket.close();
                break;
            // Ya se ha entrado en el canal.
            case "ROOMSTATE":
                connection.stable();
                handlers.onStatus({ state: "online" });
                break;
            case "NOTICE":
                if (tags["msg-id"] === "msg_channel_suspended") {
                    handlers.onStatus({ state: "error", error: "Este canal de Twitch no existe o está suspendido." });
                }
                break;
            case "PRIVMSG":
                handlers.onMessage(toMessage(message, badges));
                break;
            case "USERNOTICE": {
                // En un chat compartido, los avisos de los demás canales no son de este.
                if (tags["source-room-id"] && tags["source-room-id"] !== tags["room-id"]) break;

                const giftId = tags["msg-param-community-gift-id"];
                if (tags["msg-id"] === "submysterygift" && giftId) communityGifts.add(giftId);
                if (tags["msg-id"] === "subgift" && communityGifts.has(giftId)) break;

                handlers.onMessage({ ...toMessage(message, badges), system: true, event: describeNotice(tags) });
                break;
            }
            case "CLEARMSG":
                handlers.onDelete(tags["target-msg-id"]);
                break;
            case "CLEARCHAT":
                if (tags["target-user-id"]) {
                    const timestamp = number(tags["tmi-sent-ts"]) || Date.now();

                    handlers.onDeleteUser(tags["target-user-id"]);
                    handlers.onActivity({
                        id: `sanction-${tags["target-user-id"]}-${timestamp}`,
                        timestamp,
                        ...describeSanction(params[1] ?? "Un usuario", number(tags["ban-duration"]))
                    });
                } else handlers.onClear();
                break;
        }
    }

    const connection = openSocket({
        url: ServicesConfig.twitch.chat,
        silenceMs: 60_000,
        ping: "PING :wavyn",
        onOpen: socket => {
            socket.send("CAP REQ :twitch.tv/tags twitch.tv/commands");
            socket.send(`NICK justinfan${Math.floor(10_000 + Math.random() * 80_000)}`);
            socket.send(`JOIN #${channel.login}`);
        },
        onMessage: (data, socket) => {
            for (const line of data.split("\r\n")) if (line) handle(parseIrc(line), socket);
        },
        onClose: () => handlers.onStatus({ state: "connecting" })
    });

    return connection.close;
}

interface EventSubFrame {
    metadata: { message_type: string; message_id: string };
    payload: {
        session?: { id: string; reconnect_url?: string };
        subscription?: { type: string };
        event?: {
            message_id: string;
            user_id: string;
            user_login: string;
            user_name: string;
            message: string | { text?: string };
            category?: string;
            level?: number;
            held_at?: string;
            followed_at?: string;
        };
    };
}

/**
 * Mensajes retenidos por AutoMod y seguidores nuevos (EventSub). El navegador abre la conexión y el servidor la suscribe con el token de la
 * cuenta, que nunca llega aquí.
 */
export function connectAutoMod(channel: Channel, handlers: AutoModHandlers): Disconnect {
    /** La nueva conexión de un session_reconnect hereda las suscripciones. */
    let moved = false;

    async function subscribe(sessionId: string) {
        try {
            const { follows } = await apiRequest<{ follows: boolean }>("/api/twitch/automod", {
                method: "POST",
                body: { channelId: channel.id, sessionId }
            });

            connection.stable();
            handlers.onFollowsAvailable(follows);
        } catch (error) {
            console.warn("[Twitch] AutoMod no está disponible en este canal:", error);

            // Sin ser moderador del canal (o sin el permiso) no hay AutoMod; el resto del chat funciona igual. Con
            // cualquier otro fallo, Twitch cierra la conexión sin suscripciones y se vuelve a intentar.
            if (error instanceof ApiError && [401, 403, 409].includes(error.status)) connection.close();
        }
    }

    const connection = openSocket({
        url: ServicesConfig.twitch.eventSub,
        // Twitch envía un keepalive cada 10 s.
        silenceMs: 40_000,
        onMessage: data => {
            const { metadata, payload } = JSON.parse(data) as EventSubFrame;
            const { session, event, subscription } = payload;

            if (metadata.message_type === "session_welcome" && session) {
                if (moved) moved = false;
                else void subscribe(session.id);
            } else if (metadata.message_type === "session_reconnect" && session?.reconnect_url) {
                moved = true;
                connection.moveTo(session.reconnect_url);
            } else if (metadata.message_type === "notification" && event) {
                if (subscription?.type === "automod.message.update") {
                    handlers.onResolved(event.message_id);
                    return;
                }

                if (subscription?.type === "channel.follow") {
                    handlers.onFollow({
                        id: metadata.message_id,
                        kind: "follow",
                        text: `${event.user_name} ha empezado a seguir el canal`,
                        timestamp: Date.parse(event.followed_at ?? "") || Date.now()
                    });
                    return;
                }

                handlers.onHeld({
                    id: event.message_id,
                    platform: "Twitch",
                    user: { id: event.user_id, username: event.user_login, displayName: event.user_name },
                    message: typeof event.message === "string" ? event.message : (event.message.text ?? ""),
                    heldAt: Date.parse(event.held_at ?? "") || Date.now(),
                    level: event.level ?? 0,
                    category: event.category
                });
            }
        },
        onClose: () => {
            moved = false;
        }
    });

    return connection.close;
}
