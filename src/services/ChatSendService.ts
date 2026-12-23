// src/services/ChatSendService.ts

import { apiRequest } from "@wavyn/core/lib/api";
import { Platform } from "@wavyn/core/shared/Platform";
import type { Channels } from "@/shared/Profile";

/**
 * Enviar mensajes nuevos al chat con la cuenta vinculada de cada plataforma.
 * Solo Twitch y Kick: YouTube necesita un chat en directo activo.
 */
export const SEND_PLATFORMS = [Platform.Twitch, Platform.Kick] as const;

export type SendPlatform = (typeof SEND_PLATFORMS)[number];

/** Límite de caracteres de Twitch y Kick. */
export const SEND_MAX_LENGTH = 500;

export type SendResult = {
    platform: Platform;
    success: boolean;
    error?: string;
};

export function sendChatMessage(channels: Channels, platforms: SendPlatform[], text: string): Promise<SendResult[]> {
    return Promise.all(
        platforms.map(async platform => {
            try {
                await apiRequest("/api/chat/send", {
                    method: "POST",
                    body: { platform, channelId: channels[platform]?.id, text },
                    fallbackError: "No se pudo enviar el mensaje."
                });

                return { platform, success: true };
            } catch (error) {
                return { platform, success: false, error: error instanceof Error ? error.message : undefined };
            }
        })
    );
}
