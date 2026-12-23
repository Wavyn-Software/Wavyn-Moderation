// src/services/ChatPinService.ts

import { apiRequest } from "@wavyn/core/lib/api";
import { Platform } from "@wavyn/core/shared/Platform";

/** Fijar mensajes del chat. Solo Twitch lo permite por API: ni Kick ni YouTube tienen cómo hacerlo. */
const ENDPOINT = "/api/twitch/pin";

const FALLBACK_ERROR = "No se pudo completar la acción en Twitch.";

export type PinnedMessage = {
    messageId: string;
    text: string;
    senderName: string;
    /** null = fijado hasta que acabe el directo. */
    endsAt: string | null;
};

/** Duraciones que admite Twitch (30 s – 30 min); null = hasta que acabe el directo. */
export const PIN_DURATIONS: { label: string; seconds: number | null }[] = [
    { label: "30s", seconds: 30 },
    { label: "1m", seconds: 60 },
    { label: "5m", seconds: 300 },
    { label: "10m", seconds: 600 },
    { label: "20m", seconds: 1200 },
    { label: "30m", seconds: 1800 },
    { label: "Hasta el final del directo", seconds: null }
];

export function canPin(platform: Platform) {
    return platform === Platform.Twitch;
}

/** Motivo por el que no se puede fijar en cada plataforma sin soporte. */
export const PIN_UNAVAILABLE_REASONS: Partial<Record<Platform, string>> = {
    [Platform.Kick]: "Kick no permite fijar mensajes desde su API.",
    [Platform.YouTube]: "YouTube no permite fijar mensajes desde su API."
};

export async function getPinnedMessage(channelId: string): Promise<PinnedMessage | null> {
    const { pinned } = await apiRequest<{ pinned: PinnedMessage | null }>(`${ENDPOINT}?channelId=${channelId}`, {
        fallbackError: FALLBACK_ERROR
    });

    return pinned;
}

/** Fija un mensaje existente del chat (`messageId`) o envía uno nuevo (`text`) y lo fija. */
export async function pinMessage(
    channelId: string,
    message: { messageId: string } | { text: string },
    duration: number | null
) {
    await apiRequest(ENDPOINT, { method: "PUT", body: { channelId, ...message, duration }, fallbackError: FALLBACK_ERROR });
}

export async function unpinMessage(channelId: string, messageId: string) {
    await apiRequest(ENDPOINT, { method: "DELETE", body: { channelId, messageId }, fallbackError: FALLBACK_ERROR });
}
