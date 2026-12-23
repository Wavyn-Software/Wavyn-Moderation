// src/services/ChatModerationService.ts

import { apiRequest } from "@wavyn/core/lib/api";
import { PLATFORM_LABELS, Platform } from "@wavyn/core/shared/Platform";

export type ModerationAction = "ban" | "timeout" | "warn" | "deleteMessage";

/** Acciones de moderación disponibles en cada plataforma. */
const CAPABILITIES: Record<Platform, readonly ModerationAction[]> = {
    [Platform.Twitch]: ["ban", "timeout", "warn", "deleteMessage"],
    [Platform.Kick]: ["ban", "timeout", "deleteMessage"],
    [Platform.YouTube]: ["deleteMessage"]
};

type ModerationRequest =
    | { action: "ban"; userId: string; reason?: string }
    | { action: "timeout"; userId: string; duration: number; reason?: string }
    | { action: "warn"; userId: string; reason: string }
    | { action: "deleteMessage"; messageId: string }
    | { action: "automod"; messageId: string; decision: "ALLOW" | "DENY" };

export function canModerate(platform: Platform, action: ModerationAction) {
    return CAPABILITIES[platform].includes(action);
}

/**
 * Envía una acción de moderación al canal indicado.
 * Lanza un error con el mensaje del servidor si falla.
 */
export async function moderate(platform: Platform, channelId: string, request: ModerationRequest): Promise<void> {
    await apiRequest("/api/moderation", {
        method: "POST",
        body: { platform, channelId, ...request },
        fallbackError: `No se pudo completar la acción en ${PLATFORM_LABELS[platform]}.`
    });
}
