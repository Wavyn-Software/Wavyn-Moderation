// src/services/ChatSendService.ts

import { apiRequest } from "@wavyn/core/lib/api";
import type { SendPlatform, SendResult } from "@wavyn/core/lib/chat/send";
import { t } from "@wavyn/core/i18n";
import type { Channels } from "@/shared/Profile";

/** Envía un mensaje nuevo al chat del canal de cada plataforma, con la cuenta vinculada. */
export function sendChatMessage(channels: Channels, platforms: SendPlatform[], text: string): Promise<SendResult[]> {
    return Promise.all(
        platforms.map(async platform => {
            try {
                await apiRequest("/api/chat/send", {
                    method: "POST",
                    body: { platform, channelId: channels[platform]?.id, text },
                    fallbackError: t("moderation.chatSendService.couldntSendTheMessage")
                });

                return { platform, success: true };
            } catch (error) {
                return { platform, success: false, error: error instanceof Error ? error.message : undefined };
            }
        })
    );
}
