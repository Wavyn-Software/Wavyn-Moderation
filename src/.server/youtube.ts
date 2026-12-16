// src/.server/youtube.ts

import { HttpError } from "@/.server/http";
import { authorizedFetch } from "@/.server/tokens";
import { Platform } from "@/shared/Platform";
import type { Channel } from "@/shared/Profile";

export const YOUTUBE_API = "https://www.googleapis.com/youtube/v3";

async function request<T = unknown>(
    userId: string,
    method: string,
    path: string,
    query: Record<string, string>,
    body?: unknown
): Promise<T | null> {
    const url = `${YOUTUBE_API}${path}?${new URLSearchParams(query)}`;
    const response = await authorizedFetch(userId, Platform.YouTube, url, { method, body });
    const data = (await response.json().catch(() => null)) as
        (T & { error?: { message?: string; errors?: { reason?: string }[] } }) | null;

    if (!response.ok) {
        const reason = data?.error?.errors?.[0]?.reason;

        switch (reason) {
            case "quotaExceeded":
            case "dailyLimitExceeded":
                throw new HttpError(
                    429,
                    "Se ha agotado la cuota diaria de la API de YouTube. Se renueva a medianoche (hora del Pacífico)."
                );
            case "liveChatEnded":
            case "liveChatNotFound":
            case "liveChatDisabled":
                throw new HttpError(410, "El chat de este directo de YouTube ya no está disponible.");
            case "insufficientPermissions":
                throw new HttpError(
                    403,
                    "YouTube ha rechazado la acción: la cuenta debe ser propietaria o moderadora del canal y tener todos los permisos."
                );
        }

        if (response.status === 404) throw new HttpError(404, "YouTube no ha encontrado lo que se ha pedido.");
        if (response.status === 401) {
            throw new HttpError(409, "La conexión con YouTube no es válida. Vuelve a conectar la cuenta desde el inicio.");
        }
        if (response.status === 403) {
            throw new HttpError(403, "YouTube ha rechazado la acción: la cuenta debe ser propietaria o moderadora del canal.");
        }

        throw new HttpError(502, `Error de YouTube (${response.status}): ${data?.error?.message ?? "sin detalles"}`);
    }

    return data;
}

const VIDEO_ID = /^[\w-]{11}$/;
const CHANNEL_ID = /^UC[\w-]{22}$/;

/** El id de un vídeo a partir de su dirección (watch, live, youtu.be) o del propio id. */
function parseVideoId(value: string): string | null {
    if (VIDEO_ID.test(value)) return value;

    try {
        const url = new URL(value.includes("://") ? value : `https://${value}`);
        const host = url.hostname.replace(/^(www|m|studio)\./, "");

        if (host !== "youtube.com" && host !== "youtu.be") return null;

        const id =
            url.searchParams.get("v") ??
            (host === "youtu.be" ? url.pathname.slice(1) : /^\/(?:live|video|embed)\/([^/]+)/.exec(url.pathname)?.[1]);

        return id && VIDEO_ID.test(id) ? id : null;
    } catch {
        return null;
    }
}

async function getVideo(userId: string, videoId: string) {
    const result = await request<{
        items?: {
            snippet: { title: string; channelId: string; channelTitle: string };
            liveStreamingDetails?: { activeLiveChatId?: string };
        }[];
    }>(userId, "GET", "/videos", { part: "snippet,liveStreamingDetails", id: videoId });
    const video = result?.items?.[0];

    return video ? { ...video.snippet, liveChatId: video.liveStreamingDetails?.activeLiveChatId ?? null } : null;
}

/** Busca un canal por su @nombre, su dirección o la de uno de sus vídeos. */
export async function findChannel(userId: string, value: string): Promise<Channel | null> {
    const videoId = parseVideoId(value);
    const video = videoId ? await getVideo(userId, videoId) : null;

    const path = value.replace(/^(https?:\/\/)?((www|m)\.)?youtube\.com\//i, "").replace(/^(channel|c|user)\//, "");
    const name = path.split(/[/?#]/)[0];
    const id = video?.channelId ?? (CHANNEL_ID.test(name) ? name : null);

    if (!id && !/^@?[\p{L}\p{N}._·-]{3,60}$/u.test(name)) return null;

    const result = await request<{
        items?: { id: string; snippet: { title: string; customUrl?: string; thumbnails?: { default?: { url?: string } } } }[];
    }>(userId, "GET", "/channels", { part: "snippet", ...(id ? { id } : { forHandle: name }) });
    const item = result?.items?.[0];
    if (!item) return null;

    const channel = {
        id: item.id,
        login: item.snippet.customUrl ?? item.snippet.title,
        name: item.snippet.title,
        avatarUrl: item.snippet.thumbnails?.default?.url
    };

    // Un directo oculto no sale en la lista del canal: se guarda ese directo.
    if (videoId && video?.liveChatId && !(await getChannelLiveChatId(userId, item.id))) {
        return { ...channel, id: videoId, name: `${channel.name} · ${video.title}` };
    }

    return channel;
}

/**
 * El chat del directo que tiene activo un canal, entre sus últimos 50. Gasta 2 unidades de la cuota; la búsqueda de
 * directos de la API, 100.
 */
async function getChannelLiveChatId(userId: string, channelId: string): Promise<string | null> {
    // Listas que YouTube crea en cada canal: UULV, solo los directos; UU, todos los vídeos.
    for (const prefix of ["UULV", "UU"]) {
        const playlist = await request<{ items?: { contentDetails: { videoId: string } }[] }>(userId, "GET", "/playlistItems", {
            part: "contentDetails",
            playlistId: prefix + channelId.slice(2),
            maxResults: "50"
        }).catch((error: unknown) => {
            // El canal no tiene esa lista.
            if (error instanceof HttpError && error.status === 404) return null;
            throw error;
        });
        if (!playlist) continue;

        const ids = playlist.items?.map(({ contentDetails }) => contentDetails.videoId) ?? [];
        if (ids.length === 0) return null;

        const videos = await request<{
            items?: { liveStreamingDetails?: { actualStartTime?: string; actualEndTime?: string; activeLiveChatId?: string } }[];
        }>(userId, "GET", "/videos", { part: "liveStreamingDetails", id: ids.join(",") });

        // Los programados también tienen chat, pero aún no han empezado.
        const live = videos?.items?.find(
            ({ liveStreamingDetails: details }) => details?.activeLiveChatId && details.actualStartTime && !details.actualEndTime
        );

        return live?.liveStreamingDetails?.activeLiveChatId ?? null;
    }

    return null;
}

/** El chat del directo activo de un canal, de un directo suelto o, sin `id`, de la propia cuenta. Null si no lo hay. */
export async function getLiveChatId(userId: string, id: string): Promise<string | null> {
    if (CHANNEL_ID.test(id)) return getChannelLiveChatId(userId, id);
    if (id) return (await getVideo(userId, id))?.liveChatId ?? null;

    const result = await request<{ items?: { snippet: { liveChatId?: string } }[] }>(userId, "GET", "/liveBroadcasts", {
        part: "snippet",
        broadcastStatus: "active",
        broadcastType: "all"
    });

    return result?.items?.find(item => item.snippet.liveChatId)?.snippet.liveChatId ?? null;
}

export async function getMessages(userId: string, liveChatId: string, pageToken: string | null) {
    const result = await request<{
        items?: unknown[];
        nextPageToken?: string;
        pollingIntervalMillis?: number;
        offlineAt?: string;
    }>(userId, "GET", "/liveChat/messages", {
        part: "id,snippet,authorDetails",
        liveChatId,
        maxResults: "500",
        ...(pageToken ? { pageToken } : {})
    });

    return {
        items: result?.items ?? [],
        nextPageToken: result?.nextPageToken ?? null,
        pollingIntervalMs: result?.pollingIntervalMillis ?? 0,
        ended: Boolean(result?.offlineAt)
    };
}

export async function deleteMessage(userId: string, messageId: string) {
    await request(userId, "DELETE", "/liveChat/messages", { id: messageId });
}

export async function sendMessage(userId: string, liveChatId: string, messageText: string) {
    if (messageText.length > 200) throw new HttpError(400, "YouTube no permite mensajes de más de 200 caracteres.");

    await request(
        userId,
        "POST",
        "/liveChat/messages",
        { part: "snippet" },
        { snippet: { liveChatId, type: "textMessageEvent", textMessageDetails: { messageText } } }
    );
}
