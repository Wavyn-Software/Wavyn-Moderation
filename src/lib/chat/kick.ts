// src/lib/chat/kick.ts

import { t } from "@wavyn/core/i18n";
import ServicesConfig from "@/config/services";
import { ApiError, apiRequest } from "@wavyn/core/lib/api";
import { type ChatHandlers, type Disconnect, openSocket } from "@/lib/chat/connection";
import type { ChatFragments } from "@wavyn/core/lib/chat/fragments";
import type { ChatMessage } from "@wavyn/core/shared/ChatMessage";
import { REDEMPTION_STATUSES } from "@/shared/ModerationLog";
import { Platform } from "@wavyn/core/shared/Platform";
import type { Channel } from "@/shared/Profile";

/** Las que están en /public/badges/kick. */
const LOCAL_BADGES = new Set(["bot", "broadcaster", "moderator", "verified"]);

const RETRY_MS = 15_000;
/** El permiso se renueva cuando ha pasado esta parte de su duración. */
const RENEW_AT = 0.4;

interface KickUser {
    user_id: number;
    username: string;
    profile_picture?: string;
    identity?: { username_color?: string; badges?: { text: string; type: string; count?: number }[] } | null;
}

export interface KickChatEvent {
    message_id: string;
    broadcaster: KickUser;
    sender: KickUser;
    content: string;
    created_at?: string;
}

/** Los datos de los demás eventos. */
interface KickOtherEvent {
    follower?: KickUser;
    moderator?: KickUser;
    banned_user?: KickUser;
    /** Una recompensa reclamada, o que se ha aceptado o rechazado. */
    id?: string;
    user_input?: string;
    status?: string;
    redeemed_at?: string;
    reward?: { title?: string; cost?: number };
    redeemer?: KickUser;
    /** `expires_at`: sin él, es un baneo. */
    metadata?: { reason?: string; created_at?: string; expires_at?: string | null };
}

/** Insignias de suscriptor del canal, de menos a más meses. */
export type SubscriberBadges = { months: number; imageUrl: string }[];

/** El texto con los `[emote:id:nombre]` de Kick. */
export function parseKickEmotes(content: string): ChatFragments {
    const fragments: ChatFragments = [];
    let last = 0;

    for (const match of content.matchAll(/\[emote:(\d+):([^\]]+)\]/g)) {
        const [token, id, text] = match;

        if (match.index > last) fragments.push({ type: "text", text: content.slice(last, match.index) });

        fragments.push({ type: "emote", id, text, imageUrl: `${ServicesConfig.kick.emotes}/${id}/fullsize` });
        last = match.index + token.length;
    }

    if (last < content.length) fragments.push({ type: "text", text: content.slice(last) });

    return fragments;
}

function badgeImage(type: string, count: number, subscriberBadges: SubscriberBadges): string {
    if (LOCAL_BADGES.has(type)) return `/badges/kick/${type}.svg`;

    const subscriber = type === "subscriber" ? subscriberBadges.findLast(badge => badge.months <= count) : undefined;

    return subscriber?.imageUrl ?? `${ServicesConfig.kick.badges}/${encodeURIComponent(type)}.svg`;
}

export function toMessage(event: KickChatEvent, subscriberBadges: SubscriberBadges): ChatMessage {
    const { sender } = event;
    const badges = sender.identity?.badges ?? [];

    return {
        id: event.message_id,
        platform: Platform.Kick,
        user: {
            id: String(sender.user_id),
            username: sender.username,
            displayName: sender.username,
            color: sender.identity?.username_color,
            profileImageUrl: sender.profile_picture
        },
        timestamp: Date.parse(event.created_at ?? "") || Date.now(),
        badges: badges.map(({ type, count = 0 }) => ({ id: type, imageUrl: badgeImage(type, count, subscriberBadges) })),
        isModerator: badges.some(badge => badge.type === "moderator"),
        isBroadcaster: sender.user_id === event.broadcaster.user_id,
        fragments: parseKickEmotes(event.content)
    };
}

async function loadSubscriberBadges(slug: string): Promise<SubscriberBadges> {
    const response = await fetch(`${ServicesConfig.kick.webApi}/channels/${encodeURIComponent(slug)}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data = (await response.json()) as { subscriber_badges?: { months: number; badge_image?: { src?: string } }[] };

    return (data.subscriber_badges ?? [])
        .flatMap(badge => (badge.badge_image?.src ? [{ months: badge.months, imageUrl: badge.badge_image.src }] : []))
        .sort((a, b) => a.months - b.months);
}

/**
 * Chat de un canal de Kick. Kick solo lo entrega por webhook: el backend lo recibe mientras esta página le renueve el
 * permiso y lo publica en Redis, de donde se lee.
 */
export function connectKickChat(channel: Channel, handlers: ChatHandlers): Disconnect {
    let connection: ReturnType<typeof openSocket> | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    let subscriberBadges: SubscriberBadges = [];

    void loadSubscriberBadges(channel.login).then(
        badges => {
            subscriberBadges = badges;
        },
        error => console.warn("[Kick] No se pudieron cargar las insignias de suscriptor:", error)
    );

    handlers.onStatus({ state: "connecting" });

    function onPacket(raw: string) {
        const { message } = JSON.parse(raw) as { message?: string };
        if (!message) return;

        const { type, id, data } = JSON.parse(message) as { type: string; id: string; data: KickChatEvent & KickOtherEvent };
        const { banned_user, follower, moderator, metadata, redeemer, reward } = data;

        if (type === "chat.message.sent") handlers.onMessage(toMessage(data, subscriberBadges));
        else if (type === "channel.followed" && follower) {
            handlers.onActivity({
                id,
                kind: "follow",
                text: t("moderation.kick.startedFollowingTheChannel", { username: follower.username }),
                timestamp: Date.now()
            });
        } else if (type === "channel.reward.redemption.updated" && redeemer) {
            handlers.onModeration({
                id: `redemption-${data.id ?? id}`,
                action: "redemption",
                at: Date.parse(data.redeemed_at ?? "") || Date.now(),
                target: redeemer.username,
                targetId: String(redeemer.user_id),
                detail: data.user_input?.trim() || undefined,
                ref: data.id,
                reward: reward?.title,
                cost: reward?.cost,
                status: REDEMPTION_STATUSES.find(status => status === data.status)
            });
        } else if (type === "moderation.banned" && banned_user) {
            const timestamp = Date.parse(metadata?.created_at ?? "") || Date.now();
            const seconds = metadata?.expires_at ? (Date.parse(metadata.expires_at) - timestamp) / 1000 : 0;

            handlers.onDeleteUser(String(banned_user.user_id));
            handlers.onModeration({
                id,
                action: seconds > 0 ? "timeout" : "ban",
                at: timestamp,
                moderator: moderator?.username,
                target: banned_user.username,
                targetId: String(banned_user.user_id),
                seconds: seconds > 0 ? Math.round(seconds) : undefined,
                detail: metadata?.reason || undefined
            });
        }
    }

    const connect = (redisChannel: string) =>
        openSocket({
            url: ServicesConfig.redisSubscribe(redisChannel),
            onOpen: () => {
                connection?.stable();
                handlers.onStatus({ state: "online" });
            },
            onMessage: raw => {
                try {
                    onPacket(raw);
                } catch (error) {
                    console.warn("[Kick] Mensaje no válido:", error);
                }
            },
            onClose: () => handlers.onStatus({ state: "connecting" })
        });

    async function activate() {
        try {
            const { channel: redisChannel, expiresAt } = await apiRequest<{ channel: string; expiresAt: number }>(
                "/api/kick/chat",
                {
                    method: "POST",
                    body: { channelId: channel.id }
                }
            );
            if (closed) return;

            connection ??= connect(redisChannel);
            timer = setTimeout(() => void activate(), Math.max(RETRY_MS, (expiresAt - Date.now()) * RENEW_AT));
        } catch (error) {
            if (closed) return;

            // Se cierra para que, al recuperarse, el estado vuelva a ser el bueno.
            connection?.close();
            connection = null;
            handlers.onStatus({
                state: "error",
                error: error instanceof Error ? error.message : t("moderation.kick.cantReadTheKickChat")
            });

            // Sin sesión o sin la cuenta conectada, repetir no lo arregla.
            if (error instanceof ApiError && [401, 409].includes(error.status)) return;

            timer = setTimeout(() => void activate(), RETRY_MS);
        }
    }

    void activate();

    return () => {
        closed = true;
        clearTimeout(timer);
        connection?.close();
    };
}
