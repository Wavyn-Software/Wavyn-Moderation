// src/services/ChatReplyService.ts

import { apiRequest } from "@wavyn/core/lib/api";
import type { ChatMessage } from "@wavyn/core/shared/ChatMessage";
import { Platform } from "@wavyn/core/shared/Platform";

/**
 * Responder a mensajes del chat con la cuenta vinculada de cada plataforma. Twitch y Kick tienen respuestas reales;
 * YouTube no, así que se envía un mensaje que menciona al autor (@nombre).
 */
const MAX_LENGTH: Record<Platform, number> = {
    [Platform.Twitch]: 500,
    [Platform.Kick]: 500,
    // YouTube limita a 200 caracteres, incluida la mención "@autor ".
    [Platform.YouTube]: 200
};

/** En YouTube el nombre ya puede empezar por "@" (es el identificador del canal). */
const mention = (message: ChatMessage) => `@${message.user.displayName.replace(/^@/, "")} `;

export function getReplyMaxLength(message: ChatMessage) {
    const max = MAX_LENGTH[message.platform];

    return message.platform === Platform.YouTube ? max - mention(message).length : max;
}

export async function replyToMessage(channelId: string, message: ChatMessage, text: string) {
    const youtube = message.platform === Platform.YouTube;

    await apiRequest("/api/chat/send", {
        method: "POST",
        body: {
            platform: message.platform,
            channelId,
            text: youtube ? mention(message) + text : text,
            replyTo: youtube ? undefined : message.id,
            liveChatId: message.liveChatId
        },
        fallbackError: "No se pudo enviar la respuesta."
    });
}
