// src/services/ChatReplyService.ts

import { apiRequest } from "@wavyn/core/lib/api";
import type { ChatMessage } from "@wavyn/core/shared/ChatMessage";
import { Platform } from "@wavyn/core/shared/Platform";
import { replyMention } from "@wavyn/core/lib/chat/reply";

import { t } from "@wavyn/core/i18n";

/**
 * Responder a mensajes del chat con la cuenta vinculada de cada plataforma. Twitch y Kick tienen respuestas reales;
 * YouTube no, así que se envía un mensaje que menciona al autor (@nombre).
 */
export async function replyToMessage(channelId: string, message: ChatMessage, text: string) {
    const youtube = message.platform === Platform.YouTube;

    await apiRequest("/api/chat/send", {
        method: "POST",
        body: {
            platform: message.platform,
            channelId,
            text: youtube ? replyMention(message) + text : text,
            replyTo: youtube ? undefined : message.id,
            liveChatId: message.liveChatId
        },
        fallbackError: t("moderation.chatReplyService.couldntSendTheReply")
    });
}
