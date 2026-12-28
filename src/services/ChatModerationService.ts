// src/services/ChatModerationService.ts

import type { ModerationRequest as CoreModerationRequest } from "@wavyn/core/components/MultiChat/useMultiChatActions";
import { apiRequest } from "@wavyn/core/lib/api";
import { PLATFORM_LABELS, Platform } from "@wavyn/core/shared/Platform";
import type { ModerationAction } from "@wavyn/core/lib/chat/moderation";

import { t } from "@wavyn/core/i18n";

type ModerationRequest = CoreModerationRequest | { action: "automod"; messageId: string; decision: "ALLOW" | "DENY" };

/**
 * Envía una acción de moderación al canal indicado.
 * Lanza un error con el mensaje del servidor si falla.
 */
export async function moderate(platform: Platform, channelId: string, request: ModerationRequest): Promise<void> {
    await apiRequest("/api/moderation", {
        method: "POST",
        body: { platform, channelId, ...request },
        fallbackError: t("moderation.chatModerationService.theActionCouldNotBeCompleted", { value: PLATFORM_LABELS[platform] })
    });
}
