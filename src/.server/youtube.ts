// src/.server/youtube.ts

import { HttpError } from "@/.server/http";
import { authorizedFetch } from "@/.server/tokens";
import { Platform } from "@/shared/Platform";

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

/** El id de un vídeo a partir de su dirección (watch, live, youtu.be) o del propio id. */
export function parseVideoId(value: string): string | null {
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

export async function getVideo(userId: string, videoId: string) {
    const result = await request<{
        items?: { snippet: { title: string; channelTitle: string }; liveStreamingDetails?: { activeLiveChatId?: string } }[];
    }>(userId, "GET", "/videos", { part: "snippet,liveStreamingDetails", id: videoId });
    const video = result?.items?.[0];

    return video
        ? {
              title: video.snippet.title,
              channelTitle: video.snippet.channelTitle,
              liveChatId: video.liveStreamingDetails?.activeLiveChatId ?? null
          }
        : null;
}

/** El chat del directo elegido o, sin vídeo, del que tenga activo la propia cuenta. Null si no está en directo. */
export async function getLiveChatId(userId: string, videoId: string): Promise<string | null> {
    if (videoId) return (await getVideo(userId, videoId))?.liveChatId ?? null;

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
