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

        if (response.status === 404) throw new HttpError(404, "YouTube no ha encontrado lo que se ha pedido.");
        if (response.status === 401) {
            throw new HttpError(409, "La conexión con YouTube no es válida. Vuelve a conectar la cuenta desde tu perfil.");
        }
        if (response.status === 403) {
            throw new HttpError(403, "YouTube ha rechazado la acción: la cuenta debe ser propietaria o moderadora del canal.");
        }

        throw new HttpError(502, `Error de YouTube (${response.status}): ${data?.error?.message ?? "sin detalles"}`);
    }

    return data;
}

/** El chat del directo que tiene activo la cuenta. Null si no está en directo. */
export async function getLiveChatId(userId: string): Promise<string | null> {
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
