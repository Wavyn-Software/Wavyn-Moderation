// src/services/StreamInfoService.ts

import { apiRequest } from "@wavyn/core/lib/api";
import { Platform } from "@wavyn/core/shared/Platform";
import type { StreamInfoChanges, StreamInfoPlatform, StreamInfoState } from "@wavyn/core/shared/StreamInfo";

import type { Channels } from "@/shared/Profile";
import type { StreamInfo } from "@/shared/StreamInfo";

const PLATFORMS: StreamInfoPlatform[] = [Platform.Twitch, Platform.Kick, Platform.YouTube];

/** Por qué no se puede cambiar desde aquí en ese canal, o null si se puede. */
function blockedReason(platform: StreamInfoPlatform, info: StreamInfo): string | null {
    if (info.editable) return null;
    if (platform === Platform.YouTube) return "No hay ningún directo de YouTube en emisión ni programado.";

    return platform === Platform.Twitch
        ? "Twitch solo deja cambiarlo al dueño del canal desde otras aplicaciones: sus editores, en su gestor del directo."
        : "Kick solo deja cambiarlo en el canal propio desde otras aplicaciones: sus moderadores, desde el canal.";
}

/** La información del directo del canal de cada plataforma. */
export async function loadStreamInfo(channels: Channels): Promise<Partial<Record<StreamInfoPlatform, StreamInfoState>>> {
    const entries = await Promise.all(
        PLATFORMS.filter(platform => channels[platform]).map(async (platform): Promise<[StreamInfoPlatform, StreamInfoState]> => {
            const channel = channels[platform];
            const params = new URLSearchParams({ platform, channelId: channel?.id ?? "", login: channel?.login ?? "" });

            try {
                const info = await apiRequest<StreamInfo>(`/api/stream-info?${params}`);

                return [
                    platform,
                    {
                        info: {
                            title: info.title,
                            category: info.category,
                            blocked: blockedReason(platform, info),
                            maxTitle: info.maxTitle,
                            link: info.link
                        }
                    }
                ];
            } catch (error) {
                return [
                    platform,
                    { error: error instanceof Error ? error.message : "No se ha podido leer la información del directo." }
                ];
            }
        })
    );

    return Object.fromEntries(entries);
}

/** Cambia el título o la categoría del directo en el canal de una plataforma. */
export async function saveStreamInfo(channels: Channels, platform: StreamInfoPlatform, changes: StreamInfoChanges) {
    await apiRequest("/api/stream-info", {
        method: "PUT",
        body: { platform, channelId: channels[platform]?.id, ...changes },
        fallbackError: "No se pudo actualizar el directo."
    });
}
