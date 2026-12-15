// src/.server/twitch.ts

import { HttpError } from "@/.server/http";
import { authorizedFetch, getCredentials } from "@/.server/tokens";
import { Platform } from "@/shared/Platform";
import type { Channel } from "@/shared/Profile";

export const TWITCH_API = "https://api.twitch.tv/helix";

interface RequestOptions {
    method?: "GET" | "POST" | "PUT" | "DELETE";
    /** Una lista repite el parámetro (id=1&id=2). */
    query?: Record<string, string | number | string[] | undefined>;
    body?: unknown;
}

async function request<T = unknown>(userId: string, path: string, { method, query = {}, body }: RequestOptions = {}) {
    const params = new URLSearchParams(
        Object.entries(query).flatMap(([key, value]) =>
            value === undefined ? [] : [value].flat().map(item => [key, String(item)])
        )
    );

    const response = await authorizedFetch(userId, Platform.Twitch, `${TWITCH_API}${path}?${params}`, { method, body });
    const data = (await response.json().catch(() => null)) as {
        data?: T[];
        message?: string;
        pagination?: { cursor?: string };
    } | null;

    if (!response.ok) {
        const details = data?.message ?? "";

        if (response.status === 401) {
            throw new HttpError(
                409,
                "A tu cuenta de Twitch le faltan permisos. Vuelve a conectarla desde el inicio y acéptalos todos."
            );
        }
        if (response.status === 403) {
            throw new HttpError(403, `Twitch ha denegado la acción: comprueba que eres moderador del canal. ${details}`.trim());
        }

        throw new HttpError(
            response.status === 429 ? 429 : 502,
            `Error de Twitch (${response.status}): ${details || "sin detalles"}`
        );
    }

    return { data: data?.data ?? [], cursor: data?.pagination?.cursor };
}

/** Parámetros de las acciones de moderación: el canal y quién modera. */
async function moderator(userId: string, channelId: string) {
    const { accountId } = await getCredentials(userId, Platform.Twitch);

    return { broadcaster_id: channelId, moderator_id: accountId };
}

export async function getUsers(userId: string, ids: string[]): Promise<Channel[]> {
    const users: Channel[] = [];

    // Twitch admite 100 por petición.
    for (let index = 0; index < ids.length; index += 100) {
        const { data } = await request<{ id: string; login: string; display_name: string; profile_image_url: string }>(
            userId,
            "/users",
            { query: { id: ids.slice(index, index + 100) } }
        );

        users.push(
            ...data.map(user => ({ id: user.id, login: user.login, name: user.display_name, avatarUrl: user.profile_image_url }))
        );
    }

    return users;
}

/** Canales que modera la cuenta (sin el suyo). */
export async function getModeratedChannels(userId: string): Promise<Channel[]> {
    const { accountId } = await getCredentials(userId, Platform.Twitch);
    const ids: string[] = [];
    let after: string | undefined;

    do {
        const page = await request<{ broadcaster_id: string }>(userId, "/moderation/channels", {
            query: { user_id: accountId, first: 100, after }
        });

        ids.push(...page.data.map(channel => channel.broadcaster_id));
        after = page.cursor;
    } while (after);

    return (await getUsers(userId, ids)).sort((a, b) => a.name.localeCompare(b.name, "es"));
}

/** Imágenes de las insignias globales y del canal, por `conjunto/versión`. */
export async function getBadges(userId: string, channelId: string): Promise<Record<string, string>> {
    interface BadgeSet {
        set_id: string;
        versions: { id: string; image_url_2x: string }[];
    }

    const [globalSets, channelSets] = await Promise.all([
        request<BadgeSet>(userId, "/chat/badges/global"),
        request<BadgeSet>(userId, "/chat/badges", { query: { broadcaster_id: channelId } })
    ]);

    return Object.fromEntries(
        [...globalSets.data, ...channelSets.data].flatMap(set =>
            set.versions.map(version => [`${set.set_id}/${version.id}`, version.image_url_2x])
        )
    );
}

export async function deleteMessage(userId: string, channelId: string, messageId: string) {
    await request(userId, "/moderation/chat", {
        method: "DELETE",
        query: { ...(await moderator(userId, channelId)), message_id: messageId }
    });
}

/** Sin `duration` (segundos), es un baneo permanente. */
export async function banUser(userId: string, channelId: string, targetId: string, duration?: number, reason?: string) {
    if (duration !== undefined && (!Number.isInteger(duration) || duration < 1 || duration > 1_209_600)) {
        throw new HttpError(400, "La duración del timeout debe estar entre 1 segundo y 14 días.");
    }

    await request(userId, "/moderation/bans", {
        method: "POST",
        query: await moderator(userId, channelId),
        body: { data: { user_id: targetId, duration, reason } }
    });
}

export async function warnUser(userId: string, channelId: string, targetId: string, reason: string) {
    await request(userId, "/moderation/warnings", {
        method: "POST",
        query: await moderator(userId, channelId),
        body: { data: { user_id: targetId, reason } }
    });
}

export async function resolveAutoMod(userId: string, messageId: string, action: "ALLOW" | "DENY") {
    const { accountId } = await getCredentials(userId, Platform.Twitch);

    await request(userId, "/moderation/automod/message", {
        method: "POST",
        body: { user_id: accountId, msg_id: messageId, action }
    });
}

/**
 * Avisos de AutoMod en el WebSocket de EventSub que ha abierto el navegador: solo envía el id de la sesión, así que el
 * token no sale del servidor.
 */
export async function subscribeAutoMod(userId: string, channelId: string, sessionId: string) {
    const { accountId } = await getCredentials(userId, Platform.Twitch);

    await Promise.all(
        ["automod.message.hold", "automod.message.update"].map(type =>
            request(userId, "/eventsub/subscriptions", {
                method: "POST",
                body: {
                    type,
                    version: "1",
                    condition: { broadcaster_user_id: channelId, moderator_user_id: accountId },
                    transport: { method: "websocket", session_id: sessionId }
                }
            })
        )
    );
}

export async function sendMessage(userId: string, channelId: string, message: string, replyTo?: string): Promise<string> {
    const { accountId } = await getCredentials(userId, Platform.Twitch);
    const { data } = await request<{ message_id: string; is_sent: boolean; drop_reason?: { message?: string } | null }>(
        userId,
        "/chat/messages",
        {
            method: "POST",
            body: { broadcaster_id: channelId, sender_id: accountId, message, reply_parent_message_id: replyTo }
        }
    );

    const sent = data[0];

    if (!sent?.is_sent) throw new HttpError(422, `Twitch no ha enviado el mensaje. ${sent?.drop_reason?.message ?? ""}`.trim());

    return sent.message_id;
}

export async function getPinned(userId: string, channelId: string) {
    const { data } = await request<{
        message_id: string;
        message?: { text?: string };
        sender_user_name?: string;
        ends_at?: string | null;
    }>(userId, "/chat/pins", { query: await moderator(userId, channelId) });

    const pinned = data[0];

    return pinned
        ? {
              messageId: pinned.message_id,
              text: pinned.message?.text ?? "",
              senderName: pinned.sender_user_name ?? "",
              endsAt: pinned.ends_at ?? null
          }
        : null;
}

/** Duración de un mensaje fijado; sin ella, hasta que acabe el directo. */
export function pinDuration(value: unknown): number | undefined {
    if (value === undefined || value === null) return undefined;
    if (typeof value === "number" && Number.isInteger(value) && value >= 30 && value <= 1800) return value;

    throw new HttpError(400, "La duración debe estar entre 30 segundos y 30 minutos.");
}

export async function pinMessage(userId: string, channelId: string, messageId: string, duration?: number) {
    await request(userId, "/chat/pins", {
        method: "PUT",
        query: { ...(await moderator(userId, channelId)), message_id: messageId, duration_seconds: duration }
    });
}

export async function unpinMessage(userId: string, channelId: string, messageId: string) {
    await request(userId, "/chat/pins", {
        method: "DELETE",
        query: { ...(await moderator(userId, channelId)), message_id: messageId }
    });
}
