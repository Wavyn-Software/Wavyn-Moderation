// src/.server/twitch.ts

import { HttpError } from "@/.server/http";
import { authorizedFetch, getCredentials } from "@/.server/tokens";
import type { AnnouncementColor } from "@/shared/ChatCommands";
import type { ChatModes } from "@/shared/ChatModes";
import type { LiveStream } from "@/shared/Live";
import type { Polls } from "@/shared/Polls";
import { Platform } from "@/shared/Platform";
import type { Channel } from "@/shared/Profile";
import type { TwitchEvents } from "@/shared/TwitchEvents";
import type { BlockedTerm, UnbanRequest } from "@/shared/UnbanRequest";
import type { ViewerInfo } from "@/shared/Viewer";

export const TWITCH_API = "https://api.twitch.tv/helix";

interface RequestOptions {
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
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

/** Los permisos que tiene la cuenta conectada. */
async function getScopes(userId: string): Promise<string[]> {
    const { accessToken } = await getCredentials(userId, Platform.Twitch);
    const response = await fetch("https://id.twitch.tv/oauth2/validate", {
        headers: { Authorization: `OAuth ${accessToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(15_000)
    });
    if (!response.ok) throw new Error(`Twitch no ha validado el token (HTTP ${response.status})`);

    return ((await response.json()) as { scopes?: string[] | null }).scopes ?? [];
}

/** Los datos de un usuario del chat y desde cuándo sigue el canal. */
export async function getViewer(userId: string, channelId: string, viewerId: string): Promise<ViewerInfo> {
    const { data } = await request<{ created_at: string; profile_image_url?: string }>(userId, "/users", {
        query: { id: viewerId }
    });
    const viewer = data[0];
    const info: ViewerInfo = {
        avatarUrl: viewer?.profile_image_url || undefined,
        createdAt: Date.parse(viewer?.created_at ?? "") || undefined
    };

    try {
        // Sin el permiso, Twitch no da un error: responde como si no lo siguiera.
        if (!(await getScopes(userId)).includes("moderator:read:followers")) return { ...info, needsReconnect: true };

        const followers = await request<{ followed_at: string }>(userId, "/channels/followers", {
            query: { broadcaster_id: channelId, user_id: viewerId }
        });

        info.followedAt = Date.parse(followers.data[0]?.followed_at ?? "") || null;
    } catch (error) {
        console.warn("[Twitch] No se pudo saber si el usuario sigue el canal:", error);
    }

    return info;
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
 * Suscribe a los avisos del canal el WebSocket de EventSub que ha abierto el navegador: solo envía el id de la sesión, así
 * que el token no sale del servidor. Devuelve los que no llegarán: las cuentas conectadas antes de pedir un permiso no lo
 * tienen, y el resto les funciona igual.
 */
export async function subscribeEvents(userId: string, channelId: string, sessionId: string): Promise<TwitchEvents> {
    const { accountId } = await getCredentials(userId, Platform.Twitch);

    const subscribe = (
        type: string,
        version = "1",
        condition: Record<string, string> = { broadcaster_user_id: channelId, moderator_user_id: accountId }
    ) =>
        request(userId, "/eventsub/subscriptions", {
            method: "POST",
            body: {
                type,
                version,
                condition,
                transport: { method: "websocket", session_id: sessionId }
            }
        });

    const optional = (label: string, subscriptions: Promise<unknown>[]) =>
        Promise.all(subscriptions).then(
            () => true,
            error => {
                console.warn(`[Twitch] Sin avisos de ${label}:`, error instanceof Error ? error.message : error);

                return false;
            }
        );

    /** Solo las del propio canal: Twitch no se las da a los moderadores. */
    async function subscribeRewards(): Promise<TwitchEvents["rewards"]> {
        if (channelId !== accountId) return "text";

        const type = "channel.channel_points_custom_reward_redemption";
        const condition = { broadcaster_user_id: channelId };

        if (
            await optional("recompensas", [subscribe(`${type}.add`, "1", condition), subscribe(`${type}.update`, "1", condition)])
        ) {
            return "all";
        }

        // También falla si el canal no tiene puntos, y eso no se arregla volviendo a conectar la cuenta.
        const scopes = await getScopes(userId).catch(() => null);

        return scopes && !scopes.includes("channel:read:redemptions") ? "reconnect" : "text";
    }

    const [follows, moderation, shield, rewards] = await Promise.all([
        optional("seguidores", [subscribe("channel.follow", "2")]),
        optional("moderación", [subscribe("channel.moderate", "2")]),
        optional("modo escudo", [subscribe("channel.shield_mode.begin"), subscribe("channel.shield_mode.end")]),
        subscribeRewards(),
        subscribe("automod.message.hold"),
        subscribe("automod.message.update")
    ]);

    return { follows, moderation, shield, rewards };
}

/** Cambia los modos del chat que se indiquen. */
export async function updateChatModes(userId: string, channelId: string, modes: Partial<ChatModes>) {
    const { slow, followers, subscribers, emotes, unique } = modes;

    await request(userId, "/chat/settings", {
        method: "PATCH",
        query: await moderator(userId, channelId),
        body: {
            subscriber_mode: subscribers,
            emote_mode: emotes,
            unique_chat_mode: unique,
            ...(slow !== undefined && { slow_mode: slow !== null, slow_mode_wait_time: slow ?? undefined }),
            ...(followers !== undefined && {
                follower_mode: followers !== null,
                follower_mode_duration: followers ?? undefined
            })
        }
    });
}

export async function getShieldMode(userId: string, channelId: string): Promise<boolean> {
    const { data } = await request<{ is_active: boolean }>(userId, "/moderation/shield_mode", {
        query: await moderator(userId, channelId)
    });

    return data[0]?.is_active ?? false;
}

export async function setShieldMode(userId: string, channelId: string, active: boolean) {
    await request(userId, "/moderation/shield_mode", {
        method: "PUT",
        query: await moderator(userId, channelId),
        body: { is_active: active }
    });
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

/** Quita el baneo o el timeout de un usuario. */
export async function unbanUser(userId: string, channelId: string, targetId: string) {
    await request(userId, "/moderation/bans", {
        method: "DELETE",
        query: { ...(await moderator(userId, channelId)), user_id: targetId }
    });
}

/** Borra todos los mensajes del chat. */
export async function clearChat(userId: string, channelId: string) {
    await request(userId, "/moderation/chat", { method: "DELETE", query: await moderator(userId, channelId) });
}

/** El id de un usuario por su nombre, o null si no existe. */
export async function getUserIdByLogin(userId: string, login: string): Promise<string | null> {
    const { data } = await request<{ id: string }>(userId, "/users", { query: { login: login.toLowerCase() } });

    return data[0]?.id ?? null;
}

/** Envía un anuncio destacado al chat. */
export async function sendAnnouncement(userId: string, channelId: string, message: string, color: AnnouncementColor) {
    await request(userId, "/chat/announcements", {
        method: "POST",
        query: await moderator(userId, channelId),
        body: { message, color }
    });
}

/** Límite de caracteres del título en Twitch. */
export const MAX_TWITCH_TITLE = 140;

/** Donde cambian el título y la categoría el dueño del canal y sus editores. */
export const streamManagerUrl = (login: string) => `https://dashboard.twitch.tv/u/${encodeURIComponent(login)}/stream-manager`;

/** El título y la categoría del canal. Cualquiera puede verlos. */
export async function getStreamInfo(userId: string, channelId: string) {
    const { data } = await request<{ title: string; game_id: string; game_name: string; tags?: string[] }>(userId, "/channels", {
        query: { broadcaster_id: channelId }
    });
    const channel = data[0];

    return {
        title: channel?.title ?? "",
        category: channel?.game_id ? { id: channel.game_id, name: channel.game_name } : null,
        tags: channel?.tags ?? []
    };
}

/** Solo el dueño del canal puede cambiarlos desde otra aplicación: Twitch no lo permite a los moderadores. */
export async function updateStreamInfo(
    userId: string,
    channelId: string,
    changes: { title?: string; categoryId?: string; tags?: string[] }
) {
    const { accountId } = await getCredentials(userId, Platform.Twitch);

    if (channelId !== accountId) {
        throw new HttpError(
            403,
            "Twitch solo deja cambiar el título y la categoría al dueño del canal desde otras aplicaciones."
        );
    }
    if (changes.title !== undefined && changes.title.length > MAX_TWITCH_TITLE) {
        throw new HttpError(400, `El título de Twitch no puede superar los ${MAX_TWITCH_TITLE} caracteres.`);
    }

    await request(userId, "/channels", {
        method: "PATCH",
        query: { broadcaster_id: channelId },
        body: { title: changes.title, game_id: changes.categoryId, tags: changes.tags }
    });
}

export async function searchCategories(userId: string, query: string) {
    const { data } = await request<{ id: string; name: string; box_art_url?: string }>(userId, "/search/categories", {
        query: { query, first: 10 }
    });

    return data.map(({ id, name, box_art_url }) => ({
        id,
        name,
        imageUrl: box_art_url?.replace("52x72", "104x144") || undefined
    }));
}

/** Recomienda otro canal en el chat (un shoutout). Twitch deja uno cada 2 minutos. */
export async function shoutout(userId: string, channelId: string, targetId: string) {
    const { accountId } = await getCredentials(userId, Platform.Twitch);

    await request(userId, "/chat/shoutouts", {
        method: "POST",
        query: { from_broadcaster_id: channelId, to_broadcaster_id: targetId, moderator_id: accountId }
    });
}

/** Marca el momento actual del directo. */
export async function createMarker(userId: string, channelId: string, description?: string) {
    if (description && description.length > 140)
        throw new HttpError(400, "La nota del marcador no puede superar los 140 caracteres.");

    await request(userId, "/streams/markers", { method: "POST", body: { user_id: channelId, description } });
}

/** Las duraciones de una pausa publicitaria que acepta Twitch. */
export const COMMERCIAL_LENGTHS = [30, 60, 90, 120, 150, 180];

export async function startCommercial(userId: string, channelId: string, length: number) {
    if (!COMMERCIAL_LENGTHS.includes(length)) {
        throw new HttpError(400, "La pausa publicitaria debe durar 30, 60, 90, 120, 150 o 180 segundos.");
    }

    await request(userId, "/channels/commercial", { method: "POST", body: { broadcaster_id: channelId, length } });
}

/** Prepara una raid: Twitch envía a los espectadores a los 90 segundos o al confirmarla en Twitch. */
export async function startRaid(userId: string, channelId: string, targetId: string) {
    await request(userId, "/raids", { method: "POST", query: { from_broadcaster_id: channelId, to_broadcaster_id: targetId } });
}

export async function cancelRaid(userId: string, channelId: string) {
    await request(userId, "/raids", { method: "DELETE", query: { broadcaster_id: channelId } });
}

export async function setVip(userId: string, channelId: string, targetId: string, vip: boolean) {
    await request(userId, "/channels/vips", {
        method: vip ? "POST" : "DELETE",
        query: { broadcaster_id: channelId, user_id: targetId }
    });
}

export async function setModerator(userId: string, channelId: string, targetId: string, moderator: boolean) {
    await request(userId, "/moderation/moderators", {
        method: moderator ? "POST" : "DELETE",
        query: { broadcaster_id: channelId, user_id: targetId }
    });
}

/** Crea un clip de los últimos segundos del directo: su dirección. */
export async function createClip(userId: string, channelId: string): Promise<string> {
    const { data } = await request<{ id: string }>(userId, "/clips", { method: "POST", query: { broadcaster_id: channelId } });
    const id = data[0]?.id;

    if (!id) throw new HttpError(502, "Twitch no ha creado el clip.");

    return `https://clips.twitch.tv/${id}`;
}

/** La última encuesta y la última predicción del canal. */
export async function getPolls(userId: string, channelId: string): Promise<Polls> {
    interface HelixPoll {
        id: string;
        title: string;
        status: string;
        started_at?: string;
        duration: number;
        choices?: { id: string; title: string; votes?: number }[];
    }
    interface HelixPrediction {
        id: string;
        title: string;
        status: string;
        created_at?: string;
        prediction_window: number;
        winning_outcome_id?: string | null;
        outcomes?: { id: string; title: string; users?: number; channel_points?: number; color?: string }[];
    }

    const [polls, predictions] = await Promise.all([
        request<HelixPoll>(userId, "/polls", { query: { broadcaster_id: channelId, first: 1 } }),
        request<HelixPrediction>(userId, "/predictions", { query: { broadcaster_id: channelId, first: 1 } })
    ]);
    const poll = polls.data[0];
    const prediction = predictions.data[0];

    return {
        poll: poll && {
            id: poll.id,
            title: poll.title,
            status: poll.status,
            startedAt: poll.started_at ?? null,
            duration: poll.duration,
            choices: (poll.choices ?? []).map(({ id, title, votes }) => ({ id, title, votes: votes ?? 0 }))
        },
        prediction: prediction && {
            id: prediction.id,
            title: prediction.title,
            status: prediction.status,
            startedAt: prediction.created_at ?? null,
            window: prediction.prediction_window,
            winnerId: prediction.winning_outcome_id ?? null,
            outcomes: (prediction.outcomes ?? []).map(({ id, title, users, channel_points, color }) => ({
                id,
                title,
                users: users ?? 0,
                points: channel_points ?? 0,
                color: color ?? ""
            }))
        }
    };
}

/** Las opciones de una encuesta o predicción: de `min` a `max`, de 25 caracteres como mucho. */
function pollOptions(value: unknown, min: number, max: number, what: string) {
    const list = (Array.isArray(value) ? value : []).map(item => (typeof item === "string" ? item.trim() : "")).filter(Boolean);

    if (list.length < min || list.length > max) throw new HttpError(400, `${what} debe tener entre ${min} y ${max} opciones.`);
    if (list.some(item => item.length > 25)) throw new HttpError(400, "Cada opción puede tener como mucho 25 caracteres.");

    return list.map(title => ({ title }));
}

function pollTitle(value: unknown, max: number) {
    const title = typeof value === "string" ? value.trim() : "";

    if (!title) throw new HttpError(400, "Escribe la pregunta.");
    if (title.length > max) throw new HttpError(400, `La pregunta puede tener como mucho ${max} caracteres.`);

    return title;
}

/** Empieza una encuesta de `duration` segundos (15 s a 30 min); `points`, los puntos del canal por voto extra. */
export async function createPoll(userId: string, channelId: string, body: Record<string, unknown>) {
    const duration = Number(body.duration);
    const points = Number(body.points) || 0;

    if (!Number.isInteger(duration) || duration < 15 || duration > 1800) {
        throw new HttpError(400, "La encuesta debe durar entre 15 segundos y 30 minutos.");
    }

    await request(userId, "/polls", {
        method: "POST",
        body: {
            broadcaster_id: channelId,
            title: pollTitle(body.title, 60),
            choices: pollOptions(body.choices, 2, 5, "La encuesta"),
            duration,
            ...(points > 0 && { channel_points_voting_enabled: true, channel_points_per_vote: Math.min(points, 1_000_000) })
        }
    });
}

/** Termina la encuesta: TERMINATED muestra el resultado en el chat; ARCHIVED, no. */
export async function endPoll(userId: string, channelId: string, id: string, status: unknown) {
    if (status !== "TERMINATED" && status !== "ARCHIVED") throw new HttpError(400, "Esa acción de la encuesta no existe.");

    await request(userId, "/polls", { method: "PATCH", body: { broadcaster_id: channelId, id, status } });
}

/** Empieza una predicción con las apuestas abiertas `window` segundos (30 s a 30 min). */
export async function createPrediction(userId: string, channelId: string, body: Record<string, unknown>) {
    const openFor = Number(body.window);

    if (!Number.isInteger(openFor) || openFor < 30 || openFor > 1800) {
        throw new HttpError(400, "Las apuestas deben estar abiertas entre 30 segundos y 30 minutos.");
    }

    await request(userId, "/predictions", {
        method: "POST",
        body: {
            broadcaster_id: channelId,
            title: pollTitle(body.title, 45),
            outcomes: pollOptions(body.outcomes, 2, 10, "La predicción"),
            prediction_window: openFor
        }
    });
}

/** LOCKED cierra las apuestas; RESOLVED da los puntos a `winner`; CANCELED los devuelve. */
export async function updatePrediction(userId: string, channelId: string, id: string, status: unknown, winner: unknown) {
    if (status !== "LOCKED" && status !== "RESOLVED" && status !== "CANCELED") {
        throw new HttpError(400, "Esa acción de la predicción no existe.");
    }
    if (status === "RESOLVED" && (typeof winner !== "string" || !winner)) throw new HttpError(400, "Elige el resultado ganador.");

    await request(userId, "/predictions", {
        method: "PATCH",
        body: { broadcaster_id: channelId, id, status, winning_outcome_id: status === "RESOLVED" ? winner : undefined }
    });
}

/** Las solicitudes de desbaneo pendientes del canal. */
export async function getUnbanRequests(userId: string, channelId: string): Promise<UnbanRequest[]> {
    const { data } = await request<{
        id: string;
        user_id: string;
        user_login: string;
        user_name: string;
        text?: string;
        created_at?: string;
    }>(userId, "/moderation/unban_requests", {
        query: { ...(await moderator(userId, channelId)), status: "pending", first: 100 }
    });

    return data.map(item => ({
        id: item.id,
        userId: item.user_id,
        userLogin: item.user_login,
        userName: item.user_name,
        text: item.text ?? "",
        createdAt: item.created_at ?? null
    }));
}

/** Acepta (desbanea al usuario) o rechaza una solicitud de desbaneo, con una respuesta opcional. */
export async function resolveUnbanRequest(userId: string, channelId: string, id: string, approve: boolean, resolution?: string) {
    await request(userId, "/moderation/unban_requests", {
        method: "PATCH",
        query: {
            ...(await moderator(userId, channelId)),
            unban_request_id: id,
            status: approve ? "approved" : "denied",
            resolution_text: resolution?.trim() || undefined
        }
    });
}

/** Los términos bloqueados del canal (hasta 1000). */
export async function getBlockedTerms(userId: string, channelId: string): Promise<BlockedTerm[]> {
    const terms: BlockedTerm[] = [];
    const query = await moderator(userId, channelId);
    let after: string | undefined;

    for (let page = 0; page < 10; page++) {
        const result = await request<{ id: string; text: string; created_at?: string; expires_at?: string | null }>(
            userId,
            "/moderation/blocked_terms",
            { query: { ...query, first: 100, after } }
        );

        terms.push(
            ...result.data.map(term => ({
                id: term.id,
                text: term.text,
                createdAt: term.created_at ?? null,
                expiresAt: term.expires_at ?? null
            }))
        );
        after = result.cursor;
        if (!after) break;
    }

    return terms;
}

/** Bloquea un término en el chat (de 2 a 500 caracteres; * es un comodín). */
export async function addBlockedTerm(userId: string, channelId: string, text: string) {
    if (text.length < 2 || text.length > 500) throw new HttpError(400, "El término debe tener entre 2 y 500 caracteres.");

    await request(userId, "/moderation/blocked_terms", {
        method: "POST",
        query: await moderator(userId, channelId),
        body: { text }
    });
}

export async function removeBlockedTerm(userId: string, channelId: string, id: string) {
    await request(userId, "/moderation/blocked_terms", {
        method: "DELETE",
        query: { ...(await moderator(userId, channelId)), id }
    });
}
