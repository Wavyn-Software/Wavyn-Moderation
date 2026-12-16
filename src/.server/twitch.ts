// src/.server/twitch.ts

import { HttpError } from "@/.server/http";
import { authorizedFetch, getCredentials } from "@/.server/tokens";
import type { LiveStream } from "@/shared/Live";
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
                "A tu cuenta de Twitch le faltan permisos. Vuelve a conectarla desde tu perfil y acéptalos todos."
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

/** Los ids de los canales que modera la cuenta (sin el suyo). */
export async function getModeratedIds(userId: string): Promise<string[]> {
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

    return ids;
}

/** Canales que modera la cuenta (sin el suyo). */
export async function getModeratedChannels(userId: string): Promise<Channel[]> {
    const channels = await getUsers(userId, await getModeratedIds(userId));

    return channels.sort((a, b) => a.name.localeCompare(b.name, "es"));
}

/** Los que están en directo de esos canales. */
export async function getStreams(userId: string, channelIds: string[]): Promise<LiveStream[]> {
    interface Stream {
        user_id: string;
        user_login: string;
        user_name: string;
        game_name: string;
        title: string;
        viewer_count: number;
        started_at: string;
        thumbnail_url: string;
    }

    const streams: Stream[] = [];

    // Twitch admite 100 por petición.
    for (let index = 0; index < channelIds.length; index += 100) {
        const { data } = await request<Stream>(userId, "/streams", {
            query: { user_id: channelIds.slice(index, index + 100), first: 100 }
        });

        streams.push(...data);
    }

    const users = await getUsers(
        userId,
        streams.map(stream => stream.user_id)
    );

    return streams.map(stream => ({
        channel: {
            id: stream.user_id,
            login: stream.user_login,
            name: stream.user_name,
            avatarUrl: users.find(({ id }) => id === stream.user_id)?.avatarUrl
        },
        title: stream.title,
        category: stream.game_name || undefined,
        viewers: stream.viewer_count,
        startedAt: stream.started_at,
        thumbnailUrl: stream.thumbnail_url.replace("{width}x{height}", "640x360")
    }));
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
 * Avisos de AutoMod y de seguidores nuevos en el WebSocket de EventSub que ha abierto el navegador: solo envía el id de la
 * sesión, así que el token no sale del servidor. Devuelve si llegarán los seguidores: las cuentas conectadas antes de
 * pedir ese permiso no lo tienen, y AutoMod les funciona igual.
 */
export async function subscribeAutoMod(userId: string, channelId: string, sessionId: string): Promise<{ follows: boolean }> {
    const { accountId } = await getCredentials(userId, Platform.Twitch);

    const subscribe = (type: string, version: string) =>
        request(userId, "/eventsub/subscriptions", {
            method: "POST",
            body: {
                type,
                version,
                condition: { broadcaster_user_id: channelId, moderator_user_id: accountId },
                transport: { method: "websocket", session_id: sessionId }
            }
        });

    const follows = subscribe("channel.follow", "2").then(
        () => true,
        error => {
            console.warn("[Twitch] Sin avisos de seguidores:", error instanceof Error ? error.message : error);

            return false;
        }
    );

    await Promise.all([subscribe("automod.message.hold", "1"), subscribe("automod.message.update", "1")]);

    return { follows: await follows };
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
