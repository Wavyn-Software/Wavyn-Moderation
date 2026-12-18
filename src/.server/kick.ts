// src/.server/kick.ts

import { activateKickChat } from "@/.server/backend";
import { HttpError } from "@/.server/http";
import { authorizedFetch, getCredentials } from "@/.server/tokens";
import type { KickRewards } from "@/shared/KickReward";
import type { LiveStream } from "@/shared/Live";
import type { ViewerInfo } from "@/shared/Viewer";
import { Platform } from "@/shared/Platform";
import { type Channel, type ChannelResult, MIN_CHANNEL_SEARCH } from "@/shared/Profile";

export const KICK_API = "https://api.kick.com/public/v1";

/** La API de la propia web de Kick. No está documentada: solo se usa para lo que la oficial no ofrece. */
const KICK_SITE_API = "https://kick.com/api";

async function siteRequest<T>(path: string): Promise<T> {
    const response = await fetch(`${KICK_SITE_API}${path}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(10_000)
    });
    if (!response.ok) throw new Error(`Respuesta ${response.status}`);

    return (await response.json()) as T;
}

async function request<T = unknown>(userId: string, method: string, path: string, body?: unknown): Promise<T | undefined> {
    const response = await authorizedFetch(userId, Platform.Kick, `${KICK_API}${path}`, { method, body });
    const data = (await response.json().catch(() => null)) as { data?: T; message?: string } | null;

    if (!response.ok) {
        const details = data?.message ?? "";

        if (response.status === 401) {
            throw new HttpError(
                409,
                "A tu cuenta de Kick le faltan permisos. Vuelve a conectarla desde tu perfil y acéptalos todos."
            );
        }
        if (response.status === 403) {
            throw new HttpError(403, `Kick ha denegado la acción: comprueba que eres moderador del canal. ${details}`.trim());
        }

        throw new HttpError(
            response.status === 429 ? 429 : 502,
            `Error de Kick (${response.status}): ${details || "sin detalles"}`
        );
    }

    return data?.data;
}

/** Busca un canal por su nombre o su dirección (kick.com/<nombre>). */
export async function findChannel(userId: string, value: string): Promise<Channel | null> {
    const slug = value
        .replace(/^(https?:\/\/)?(www\.)?kick\.com\//i, "")
        .replace(/^@/, "")
        .split(/[/?#]/)[0]
        .toLowerCase();

    if (!/^[\w-]{1,25}$/.test(slug)) return null;

    const channels = await request<{ broadcaster_user_id: number; slug: string }[]>(
        userId,
        "GET",
        `/channels?slug=${encodeURIComponent(slug)}`
    );
    const channel = channels?.[0];
    if (!channel) return null;

    const id = String(channel.broadcaster_user_id);
    // Solo para mostrarlo: sin estos datos, el canal vale igual.
    const users = await request<{ user_id: number; name: string; profile_picture?: string }[]>(
        userId,
        "GET",
        `/users?id=${id}`
    ).catch(() => null);
    const user = users?.find(({ user_id }) => String(user_id) === id);

    return { id, login: channel.slug, name: user?.name ?? channel.slug, avatarUrl: user?.profile_picture || undefined };
}

/** Los que están en directo de esos canales. */
export async function getStreams(userId: string, channels: Channel[]): Promise<LiveStream[]> {
    interface StreamChannel {
        broadcaster_user_id: number;
        slug: string;
        stream_title?: string;
        category?: { name?: string };
        stream?: { is_live?: boolean; start_time?: string; thumbnail?: string; viewer_count?: number };
    }

    const byId = new Map(channels.map(channel => [channel.id, channel]));
    const ids = [...byId.keys()];
    const found: StreamChannel[] = [];

    // Kick admite 50 por petición.
    for (let index = 0; index < ids.length; index += 50) {
        const query = new URLSearchParams(ids.slice(index, index + 50).map(id => ["broadcaster_user_id", id]));

        found.push(...((await request<StreamChannel[]>(userId, "GET", `/channels?${query}`)) ?? []));
    }

    return found.flatMap(({ broadcaster_user_id, slug, stream_title, category, stream }) => {
        const channel = byId.get(String(broadcaster_user_id));
        if (!channel || !stream?.is_live) return [];

        return [
            {
                channel: { ...channel, login: slug },
                title: stream_title ?? "",
                category: category?.name || undefined,
                viewers: stream.viewer_count ?? 0,
                startedAt: stream.start_time ?? "",
                thumbnailUrl: stream.thumbnail || undefined
            }
        ];
    });
}

interface SiteChannel {
    user_id: number;
    slug: string;
    is_banned?: boolean;
    isLive?: boolean;
    followersCount?: number;
    user?: { username?: string; profilePic?: string | null };
}

/** El buscador de la web de Kick no acepta textos más cortos. */
const MIN_SITE_SEARCH = 3;

async function searchSite(query: string): Promise<ChannelResult[]> {
    if (query.length < MIN_SITE_SEARCH) return [];

    const { channels } = await siteRequest<{ channels?: SiteChannel[] }>(`/search?searched_word=${encodeURIComponent(query)}`);

    return (channels ?? [])
        .filter(channel => !channel.is_banned)
        .map(({ user_id, slug, isLive, followersCount, user }) => ({
            id: String(user_id),
            login: slug,
            name: user?.username ?? slug,
            avatarUrl: user?.profilePic || undefined,
            followers: followersCount ?? 0,
            live: isLive === true
        }));
}

/**
 * Canales que se sugieren al escribir, como en el Multiview (`KickService.searchChannels` de la API): primero el de ese
 * nombre exacto (API oficial) y después los que encuentra el buscador de la web de Kick. Si ese buscador no responde,
 * queda solo el nombre exacto.
 */
export async function searchChannels(userId: string, value: string): Promise<ChannelResult[]> {
    const query = value.trim().toLowerCase().slice(0, 50);
    if (query.length < MIN_CHANNEL_SEARCH) return [];

    const [exact, found] = await Promise.allSettled([findChannel(userId, query), searchSite(query)]);

    if (found.status === "rejected") {
        console.warn("[Kick] El buscador no responde, se busca solo el nombre exacto:", found.reason);
        if (exact.status === "rejected") throw exact.reason;
    }

    const channel = exact.status === "fulfilled" ? exact.value : null;
    const others = found.status === "fulfilled" ? found.value : [];
    if (!channel) return others;

    // Los seguidores y el directo solo los da el buscador.
    return [{ ...others.find(({ id }) => id === channel.id), ...channel }, ...others.filter(({ id }) => id !== channel.id)];
}

/**
 * Si la cuenta modera el canal. La API oficial no lo dice, así que se pregunta a la de la web de Kick, que es pública y
 * no necesita el token. Si no responde bien se lanza un error: no es lo mismo que no ser moderador.
 */
export async function isModerator(userId: string, channel: Channel): Promise<boolean> {
    // Sin `id`, los datos de la propia cuenta, con su nombre actual.
    const account = (await request<{ user_id: number; name: string }[]>(userId, "GET", "/users"))?.[0];

    try {
        if (!account) throw new Error("Kick no ha devuelto la cuenta");

        const member = await siteRequest<{ id?: number; is_moderator?: boolean; is_channel_owner?: boolean }>(
            `/v2/channels/${encodeURIComponent(channel.login)}/users/${encodeURIComponent(account.name)}`
        );
        if (member.id !== account.user_id || typeof member.is_moderator !== "boolean") throw new Error("Respuesta inesperada");

        return member.is_moderator || member.is_channel_owner === true;
    } catch (error) {
        console.error(`[Kick] No se pudo comprobar si la cuenta modera ${channel.login}:`, error);

        throw new HttpError(
            502,
            "No se ha podido comprobar en Kick si eres moderador de ese canal. Inténtalo de nuevo en unos minutos."
        );
    }
}

/**
 * Los datos de un usuario en el canal. La API oficial no los da: son los de la web de Kick, que no están documentados, así
 * que cualquiera puede faltar.
 */
export async function getViewer(channel: string, username: string): Promise<ViewerInfo> {
    const member = await siteRequest<{ profile_pic?: string | null; following_since?: string | null; subscribed_for?: number }>(
        `/v2/channels/${encodeURIComponent(channel)}/users/${encodeURIComponent(username)}`
    );
    const { profile_pic, following_since, subscribed_for } = member;

    return {
        avatarUrl: profile_pic || undefined,
        followedAt: following_since === null ? null : Date.parse(following_since ?? "") || undefined,
        subscribedMonths: subscribed_for || undefined
    };
}

export async function deleteMessage(userId: string, messageId: string) {
    await request(userId, "DELETE", `/chat/${encodeURIComponent(messageId)}`);
}

/** Sin `duration` (segundos), es un baneo permanente. */
export async function banUser(userId: string, channelId: string, targetId: string, duration?: number, reason?: string) {
    // Kick cuenta en minutos, hasta 7 días.
    const minutes = duration === undefined ? undefined : Math.ceil(duration / 60);

    if (minutes !== undefined && !(minutes >= 1 && minutes <= 10_080)) {
        throw new HttpError(400, "La duración del timeout en Kick debe estar entre 1 minuto y 7 días.");
    }

    await request(userId, "POST", "/moderation/bans", {
        broadcaster_user_id: Number(channelId),
        user_id: Number(targetId),
        duration: minutes,
        reason: reason?.slice(0, 100)
    });
}

export async function sendMessage(userId: string, channelId: string, content: string, replyTo?: string) {
    const result = await request<{ is_sent?: boolean }>(userId, "POST", "/chat", {
        type: "user",
        broadcaster_user_id: Number(channelId),
        content,
        reply_to_message_id: replyTo
    });

    if (result?.is_sent === false) throw new HttpError(422, "Kick no ha enviado el mensaje.");
}

/** Activa el chat del canal en el backend (Kick solo lo entrega por webhook). */
export async function openChat(userId: string, channelId: string) {
    const { accessToken } = await getCredentials(userId, Platform.Kick);

    try {
        return await activateKickChat(accessToken, Number(channelId));
    } catch (error) {
        console.error(`[Kick] No se pudo abrir el chat de ${channelId}:`, error);

        throw new HttpError(502, "No se puede recibir el chat de Kick en este momento. Se volverá a intentar automáticamente.");
    }
}

/** Quita el baneo o el timeout de un usuario. */
export async function unbanUser(userId: string, channelId: string, targetId: string) {
    await request(userId, "DELETE", "/moderation/bans", {
        broadcaster_user_id: Number(channelId),
        user_id: Number(targetId)
    });
}

/** El id de un usuario por su nombre (web de Kick, sin documentar), o null si no se encuentra. */
export async function getUserIdByName(channel: string, username: string): Promise<string | null> {
    try {
        const member = await siteRequest<{ id?: number }>(
            `/v2/channels/${encodeURIComponent(channel)}/users/${encodeURIComponent(username)}`
        );

        return member.id ? String(member.id) : null;
    } catch {
        return null;
    }
}

/** El chat suelto del canal: ahí se hace lo que la API de Kick no deja (modos del chat, fijar, vaciar). */
export const popoutChatUrl = (login: string) => `https://kick.com/popout/${encodeURIComponent(login)}/chat`;

/** La página del canal: sus moderadores cambian desde ahí el título y la categoría. */
export const channelUrl = (login: string) => `https://kick.com/${encodeURIComponent(login)}`;

/** Límite de caracteres del título en Kick. */
export const MAX_KICK_TITLE = 100;

/** El título y la categoría del canal. */
export async function getStreamInfo(userId: string, channelId: string) {
    const channels = await request<
        { stream_title?: string; category?: { id?: number; name?: string }; custom_tags?: string[]; tags?: string[] }[]
    >(userId, "GET", `/channels?broadcaster_user_id=${encodeURIComponent(channelId)}`);
    const channel = channels?.[0];
    const category = channel?.category;

    return {
        title: channel?.stream_title ?? "",
        category: category?.id ? { id: String(category.id), name: category.name ?? "" } : null,
        // Kick no siempre dice las que tiene.
        tags: channel?.custom_tags ?? channel?.tags ?? null
    };
}

/** La API solo deja cambiarlos en el canal de la propia cuenta (permiso channel:write). */
export async function updateStreamInfo(
    userId: string,
    channelId: string,
    changes: { title?: string; categoryId?: string; tags?: string[] }
) {
    const { accountId } = await getCredentials(userId, Platform.Kick);

    if (channelId !== accountId) {
        throw new HttpError(403, "Kick solo deja cambiar el título y la categoría del canal propio desde otras aplicaciones.");
    }
    if (changes.title !== undefined && changes.title.length > MAX_KICK_TITLE) {
        throw new HttpError(400, `El título de Kick no puede superar los ${MAX_KICK_TITLE} caracteres.`);
    }

    await request(userId, "PATCH", "/channels", {
        stream_title: changes.title,
        category_id: changes.categoryId === undefined ? undefined : Number(changes.categoryId),
        custom_tags: changes.tags
    });
}

export async function searchCategories(userId: string, query: string) {
    const categories = await request<{ id: number; name: string; thumbnail?: string }[]>(
        userId,
        "GET",
        `/categories?q=${encodeURIComponent(query)}`
    );

    return (categories ?? []).slice(0, 10).map(({ id, name, thumbnail }) => ({
        id: String(id),
        name,
        imageUrl: thumbnail || undefined
    }));
}

/** Donde se gestionan las recompensas en Kick. */
export const DASHBOARD_URL = "https://dashboard.kick.com";

/** Las recompensas de puntos del canal de la cuenta. */
export async function getRewards(userId: string): Promise<KickRewards> {
    const rewards = await request<
        {
            id: string;
            title?: string;
            description?: string;
            cost?: number;
            background_color?: string;
            is_enabled?: boolean;
            is_paused?: boolean;
            is_user_input_required?: boolean;
            should_redemptions_skip_request_queue?: boolean;
        }[]
    >(userId, "GET", "/channels/rewards");

    return {
        link: DASHBOARD_URL,
        rewards: (rewards ?? []).map(reward => ({
            id: reward.id,
            title: reward.title ?? "",
            description: reward.description ?? "",
            cost: reward.cost ?? 0,
            color: reward.background_color ?? "",
            enabled: reward.is_enabled ?? false,
            paused: reward.is_paused ?? false,
            userInput: reward.is_user_input_required ?? false,
            skipQueue: reward.should_redemptions_skip_request_queue ?? false
        }))
    };
}

/** Los campos de Kick a partir de los de Wavyn, comprobados. Al crear, el nombre y el coste son obligatorios. */
export function rewardFields(body: Record<string, unknown>, create: boolean): Record<string, unknown> {
    const fields: Record<string, unknown> = {};

    if (typeof body.title === "string") {
        const title = body.title.trim();
        if (!title || title.length > 50) throw new HttpError(400, "El nombre debe tener entre 1 y 50 caracteres.");
        fields.title = title;
    } else if (create) {
        throw new HttpError(400, "Escribe el nombre de la recompensa.");
    }

    if (body.cost !== undefined) {
        if (typeof body.cost !== "number" || !Number.isInteger(body.cost) || body.cost < 1) {
            throw new HttpError(400, "El coste debe ser de al menos 1 punto.");
        }
        fields.cost = body.cost;
    } else if (create) {
        throw new HttpError(400, "Indica cuántos puntos cuesta.");
    }

    if (typeof body.description === "string") {
        if (body.description.length > 200) throw new HttpError(400, "La descripción no puede pasar de 200 caracteres.");
        fields.description = body.description.trim();
    }

    if (body.color !== undefined) {
        if (typeof body.color !== "string" || !/^#[\da-f]{6}$/i.test(body.color)) {
            throw new HttpError(400, "El color debe ser como #00e701.");
        }
        fields.background_color = body.color;
    }

    const flags: [string, string][] = [
        ["enabled", "is_enabled"],
        ["userInput", "is_user_input_required"],
        ["skipQueue", "should_redemptions_skip_request_queue"],
        ...(create ? [] : ([["paused", "is_paused"]] as [string, string][]))
    ];
    for (const [key, kick] of flags) {
        if (typeof body[key] === "boolean") fields[kick] = body[key];
    }

    if (Object.keys(fields).length === 0) throw new HttpError(400, "No hay nada que cambiar.");

    return fields;
}

export async function createReward(userId: string, fields: Record<string, unknown>) {
    await request(userId, "POST", "/channels/rewards", fields);
}

/** Kick solo deja cambiar o borrar las recompensas creadas por la misma aplicación. */
async function changeReward(userId: string, method: "PATCH" | "DELETE", id: string, fields?: Record<string, unknown>) {
    if (!/^[\dA-Za-z]+$/.test(id)) throw new HttpError(400, "La recompensa no es válida.");

    try {
        await request(userId, method, `/channels/rewards/${id}`, fields);
    } catch (error) {
        if (error instanceof HttpError && error.status === 403) {
            throw new HttpError(
                403,
                "Kick solo deja editar o borrar las recompensas creadas desde Wavyn: esta se cambia en su panel."
            );
        }
        throw error;
    }
}

export const updateReward = (userId: string, id: string, fields: Record<string, unknown>) =>
    changeReward(userId, "PATCH", id, fields);

export const deleteReward = (userId: string, id: string) => changeReward(userId, "DELETE", id);
