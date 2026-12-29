// src/lib/chat/twitch.ts

import { t } from "@wavyn/core/i18n";
import ServicesConfig from "@/config/services";
import { ApiError, apiRequest } from "@wavyn/core/lib/api";
import { type ChatHandlers, type Disconnect, openSocket, type TwitchEventHandlers } from "@/lib/chat/connection";
import type { ChatFragments } from "@wavyn/core/lib/chat/fragments";
import { parseModerate, type TwitchModerateEvent } from "@wavyn/core/lib/chat/moderationLog";
import type { ChatEvent, ChatMessage } from "@wavyn/core/shared/ChatMessage";
import type { ChatModes } from "@wavyn/core/shared/ChatModes";
import type { ModerationLogAction, RedemptionStatus } from "@/shared/ModerationLog";
import { Platform } from "@wavyn/core/shared/Platform";
import type { Channel } from "@/shared/Profile";
import type { TwitchEvents } from "@/shared/TwitchEvents";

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

/** Los niveles de los bits, del más alto: cada uno con su GIF en public/bits (`<nivel>.gif`). */
const BIT_TIERS = [100_000, 10_000, 5_000, 1_000, 100, 1];

/** Los cheermotes globales de Twitch (en minúsculas): los de cada canal se reconocen porque suman los bits. */
const CHEER_PREFIXES = new Set([
    "cheer",
    "doodlecheer",
    "biblethump",
    "cheerwhal",
    "corgo",
    "uni",
    "showlove",
    "party",
    "seemsgood",
    "pride",
    "kappa",
    "frankerz",
    "heyguys",
    "dansgame",
    "elegiggle",
    "trihard",
    "kreygasm",
    "4head",
    "swiftrage",
    "notlikethis",
    "failfish",
    "vohiyo",
    "pjsalt",
    "mrdestructoid",
    "bday",
    "ripcheer",
    "shamrock",
    "streamlabs",
    "muxy",
    "holidaycheer",
    "goal",
    "anon",
    "charity",
    "bitboss"
]);

/** Una palabra que puede ser un cheer: el nombre del cheermote (acaba en letra) y los bits (`Cheer100`). */
const CHEER_TOKEN = /(?<=^|\s)([A-Za-z0-9]*[A-Za-z])(\d+)(?=\s|$)/g;

/**
 * Los cheers del mensaje (`Cheer20`) como el bit de su nivel y el número al lado. Por IRC llegan como texto: se toman
 * los de los cheermotes conocidos y, si las palabras con número suman justo los bits del mensaje, todas (los
 * cheermotes propios del canal). Así una palabra cualquiera acabada en número no se convierte.
 */
export function parseCheers(fragments: ChatFragments, bits: number): ChatFragments {
    if (bits <= 0) return fragments;

    const candidates = fragments.flatMap(fragment => (fragment.type === "text" ? [...fragment.text.matchAll(CHEER_TOKEN)] : []));
    const total = candidates.reduce((sum, match) => sum + Number(match[2]), 0);
    const isCheer = (prefix: string) => total === bits || CHEER_PREFIXES.has(prefix.toLowerCase());

    return fragments.flatMap(fragment => {
        if (fragment.type !== "text") return [fragment];

        const parts: ChatFragments = [];
        let last = 0;

        for (const match of fragment.text.matchAll(CHEER_TOKEN)) {
            const [word, prefix, amount] = match;
            if (!isCheer(prefix)) continue;

            const start = match.index ?? 0;
            if (start > last) parts.push({ type: "text", text: fragment.text.slice(last, start) });

            const value = Number(amount);
            const tier = BIT_TIERS.find(tier => value >= tier) ?? 1;
            parts.push({ type: "emote", id: `bits-${value}`, text: word, imageUrl: `/bits/${tier}.gif` });
            parts.push({ type: "text", text: String(value) });
            last = start + word.length;
        }

        if (last < fragment.text.length) parts.push({ type: "text", text: fragment.text.slice(last) });

        return parts;
    });
}

const number = (value: string | undefined) => Number(value) || 0;

function tier(plan: string | undefined) {
    if (plan === "Prime") return "Prime";

    return t("moderation.twitch.tier", { tier: plan === "3000" ? 3 : plan === "2000" ? 2 : 1 });
}

/** El aviso de un USERNOTICE (suscripciones, regalos, raids, anuncios). */
export function describeNotice(tags: Tags): ChatEvent {
    const name = tags["display-name"] || tags.login || t("moderation.twitch.anonymous");
    const plan = tier(tags["msg-param-sub-plan"]);

    switch (tags["msg-id"]) {
        case "sub":
            return { kind: "subscription", text: t("moderation.twitch.subscribedWith", { name, plan }) };
        case "resub": {
            const months = number(tags["msg-param-cumulative-months"]);
            return { kind: "resubscription", text: t("moderation.twitch.resub", { name, plan, count: months }) };
        }
        case "subgift": {
            const recipient = tags["msg-param-recipient-display-name"] || tags["msg-param-recipient-user-name"];
            return { kind: "gift", text: t("moderation.twitch.giftedASubscriptionTo", { name, plan, recipient }), amount: 1 };
        }
        case "submysterygift": {
            const count = number(tags["msg-param-mass-gift-count"]);
            return {
                kind: "community-gift",
                text: t("moderation.twitch.gifts", { name, plan, count }),
                amount: count
            };
        }
        case "raid": {
            const viewers = number(tags["msg-param-viewerCount"]);
            return {
                kind: "raid",
                text: t("moderation.twitch.raid", { name: tags["msg-param-displayName"] || name, count: viewers }),
                amount: viewers
            };
        }
        case "announcement":
            return { kind: "announcement", text: t("moderation.twitch.announcementFrom", { name }) };
        default:
            return { kind: "other", text: tags["system-msg"] || t("moderation.twitch.noticeFrom", { name }) };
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

    const unknown = { id, login: "", displayName: t("moderation.twitch.anotherChannel") };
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
    const name = tags["display-name"] || tags.login || t("moderation.twitch.anonymous");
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
        fragments: parseCheers(parseEmotes(text, tags.emotes ?? ""), bits)
    };

    if (bits > 0) message.event = { kind: "bits", text: t("moderation.twitch.bits", { name, count: bits }), amount: bits };
    // Solo llegan por el chat los canjes de recompensas que piden un texto. No dice de cuál es.
    else if (tags["custom-reward-id"])
        message.event = { kind: "redemption", text: t("moderation.twitch.redeemedAReward", { name }) };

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
                handlers.onModes(parseModes(tags));
                break;
            case "NOTICE":
                if (tags["msg-id"] === "msg_channel_suspended") {
                    handlers.onStatus({ state: "error", error: t("moderation.twitch.thisTwitchChannelDoesntExistOr") });
                }
                break;
            case "PRIVMSG": {
                const received = toMessage(message, badges);

                handlers.onMessage(received);

                // En un chat compartido, las recompensas de los demás canales no son de este.
                if (received.event?.kind !== "redemption" || (received.source && received.source.id !== channel.id)) break;

                handlers.onModeration({
                    id: `redemption-${received.id}`,
                    action: "redemption",
                    at: received.timestamp,
                    target: received.user.displayName,
                    targetId: received.user.id,
                    detail: params[1]?.trim() || undefined,
                    ref: received.id
                });
                break;
            }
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
                handlers.onModeration({
                    id: `delete-${tags["target-msg-id"]}`,
                    action: "delete",
                    at: number(tags["tmi-sent-ts"]) || Date.now(),
                    target: tags.login,
                    detail: params[1]
                });
                break;
            case "CLEARCHAT": {
                const targetId = tags["target-user-id"];
                const at = number(tags["tmi-sent-ts"]) || Date.now();
                const seconds = number(tags["ban-duration"]) || undefined;

                if (targetId) handlers.onDeleteUser(targetId);
                else handlers.onClear();

                handlers.onModeration({
                    id: `clear-${targetId}-${at}`,
                    action: !targetId ? "clear" : seconds ? "timeout" : "ban",
                    at,
                    target: params[1],
                    targetId,
                    seconds
                });
                break;
            }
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

/** Los modos del chat de un ROOMSTATE: todos al entrar y después solo el que cambia. */
function parseModes(tags: Record<string, string>): Partial<ChatModes> {
    const modes: Partial<ChatModes> = {};

    if (tags.slow !== undefined) modes.slow = number(tags.slow) || null;
    if (tags["followers-only"] !== undefined) {
        modes.followers = tags["followers-only"] === "-1" ? null : number(tags["followers-only"]);
    }
    if (tags["subs-only"] !== undefined) modes.subscribers = tags["subs-only"] === "1";
    if (tags["emote-only"] !== undefined) modes.emotes = tags["emote-only"] === "1";
    if (tags.r9k !== undefined) modes.unique = tags.r9k === "1";

    return modes;
}

interface EventSubFrame {
    metadata: { message_type: string; message_id: string; message_timestamp?: string };
    payload: {
        session?: { id: string; reconnect_url?: string };
        subscription?: { type: string };
        event?: unknown;
    };
}

interface AutoModEvent {
    message_id: string;
    user_id: string;
    user_login: string;
    user_name: string;
    message: string | { text?: string };
    category?: string;
    level?: number;
    held_at?: string;
    /** Solo al resolverlo: aprobado, rechazado o caducado. */
    status?: string;
    moderator_user_name?: string;
}

interface TwitchRedemptionEvent {
    id: string;
    user_id: string;
    user_name: string;
    user_input?: string;
    status: string;
    reward: { title: string; cost: number };
    redeemed_at: string;
}

const REDEMPTION_STATUS: Record<string, RedemptionStatus | undefined> = {
    unfulfilled: "pending",
    fulfilled: "accepted",
    canceled: "rejected"
};

const getText = ({ message }: AutoModEvent) => (typeof message === "string" ? message : (message?.text ?? ""));

const AUTOMOD_ACTIONS: Record<string, ModerationLogAction | undefined> = { approved: "automod_allow", denied: "automod_deny" };

/**
 * Lo que no llega por el chat (EventSub): mensajes retenidos por AutoMod, seguidores nuevos y acciones de moderación. El
 * navegador abre la conexión y el servidor la suscribe con el token de la cuenta, que nunca llega aquí.
 */
export function connectTwitchEvents(channel: Channel, handlers: TwitchEventHandlers): Disconnect {
    /** La nueva conexión de un session_reconnect hereda las suscripciones. */
    let moved = false;

    async function subscribe(sessionId: string) {
        try {
            const events = await apiRequest<TwitchEvents>("/api/twitch/events", {
                method: "POST",
                body: { channelId: channel.id, sessionId }
            });

            connection.stable();
            handlers.onAvailable(events);
        } catch (error) {
            console.warn("[Twitch] Los avisos de moderación no están disponibles en este canal:", error);
            handlers.onAvailable(
                null,
                error instanceof Error ? error.message : t("moderation.twitch.twitchNoticesAreNotAvailable")
            );

            // Sin ser moderador del canal (o sin el permiso) no hay avisos; el chat funciona igual. Con cualquier otro
            // fallo, Twitch cierra la conexión sin suscripciones y se vuelve a intentar.
            if (error instanceof ApiError && [401, 403, 409].includes(error.status)) connection.close();
        }
    }

    function handle(type: string, id: string, at: number, data: unknown) {
        switch (type) {
            case "automod.message.hold": {
                const event = data as AutoModEvent;

                handlers.onHeld({
                    id: event.message_id,
                    platform: "Twitch",
                    user: { id: event.user_id, username: event.user_login, displayName: event.user_name },
                    message: getText(event),
                    heldAt: Date.parse(event.held_at ?? "") || at,
                    level: event.level ?? 0,
                    category: event.category
                });
                break;
            }
            case "automod.message.update": {
                const event = data as AutoModEvent;
                const action = AUTOMOD_ACTIONS[event.status?.toLowerCase() ?? ""];

                handlers.onResolved(event.message_id);

                if (action) {
                    handlers.onModeration({
                        id,
                        action,
                        at,
                        moderator: event.moderator_user_name || undefined,
                        target: event.user_name,
                        targetId: event.user_id,
                        detail: getText(event) || undefined,
                        ref: event.message_id
                    });
                }
                break;
            }
            case "channel.follow": {
                const event = data as { user_name: string; followed_at?: string };

                handlers.onFollow({
                    id,
                    kind: "follow",
                    text: t("moderation.twitch.startedFollowingTheChannel", { user_name: event.user_name }),
                    timestamp: Date.parse(event.followed_at ?? "") || at
                });
                break;
            }
            case "channel.moderate": {
                const entry = parseModerate(data as TwitchModerateEvent, at);

                if (entry) handlers.onModeration({ id, ...entry });
                break;
            }
            case "channel.channel_points_custom_reward_redemption.add":
            case "channel.channel_points_custom_reward_redemption.update": {
                const event = data as TwitchRedemptionEvent;

                handlers.onModeration({
                    id: `redemption-${event.id}`,
                    action: "redemption",
                    at: Date.parse(event.redeemed_at) || at,
                    target: event.user_name,
                    targetId: event.user_id,
                    detail: event.user_input?.trim() || undefined,
                    ref: event.id,
                    reward: event.reward.title,
                    cost: event.reward.cost,
                    status: REDEMPTION_STATUS[event.status]
                });
                break;
            }
            case "channel.shield_mode.begin":
            case "channel.shield_mode.end": {
                const active = type.endsWith("begin");
                const { moderator_user_name } = data as { moderator_user_name?: string };

                handlers.onShield(active);
                handlers.onModeration({ id, action: active ? "shield" : "shieldoff", at, moderator: moderator_user_name });
                break;
            }
        }
    }

    const connection = openSocket({
        url: ServicesConfig.twitch.eventSub,
        // Twitch envía un keepalive cada 10 s.
        silenceMs: 40_000,
        onMessage: raw => {
            const { metadata, payload } = JSON.parse(raw) as EventSubFrame;
            const { session, event, subscription } = payload;

            if (metadata.message_type === "session_welcome" && session) {
                if (moved) moved = false;
                else void subscribe(session.id);
            } else if (metadata.message_type === "session_reconnect" && session?.reconnect_url) {
                moved = true;
                connection.moveTo(session.reconnect_url);
            } else if (metadata.message_type === "notification" && event && subscription) {
                const at = Date.parse(metadata.message_timestamp ?? "") || Date.now();

                handle(subscription.type, metadata.message_id, at, event);
            }
        },
        onClose: () => {
            moved = false;
        }
    });

    return connection.close;
}
