// src/services/ChatPinService.ts

import { apiRequest } from "@wavyn/core/lib/api";
import { Platform } from "@wavyn/core/shared/Platform";
import type { PinnedMessage } from "@wavyn/core/lib/chat/pin";

import { t } from "@wavyn/core/i18n";

/** Fijar mensajes del chat. Solo Twitch lo permite por API: ni Kick ni YouTube tienen cómo hacerlo. */
const ENDPOINT = "/api/twitch/pin";

const FALLBACK_ERROR = () => t("moderation.chatPinService.theActionCouldNotBeCompleted");

export async function getPinnedMessage(channelId: string): Promise<PinnedMessage | null> {
    const { pinned } = await apiRequest<{ pinned: PinnedMessage | null }>(`${ENDPOINT}?channelId=${channelId}`, {
        fallbackError: FALLBACK_ERROR()
    });

    return pinned;
}

/** Fija un mensaje existente del chat (`messageId`) o envía uno nuevo (`text`) y lo fija. */
export async function pinMessage(channelId: string, message: { messageId: string } | { text: string }, duration: number | null) {
    await apiRequest(ENDPOINT, { method: "PUT", body: { channelId, ...message, duration }, fallbackError: FALLBACK_ERROR() });
}

export async function unpinMessage(channelId: string, messageId: string) {
    await apiRequest(ENDPOINT, { method: "DELETE", body: { channelId, messageId }, fallbackError: FALLBACK_ERROR() });
}
