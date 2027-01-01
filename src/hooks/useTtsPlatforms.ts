// src/hooks/useTtsPlatforms.ts

import { useEffect, useState } from "react";

import { apiRequest } from "@wavyn/core/lib/api";
import type { Platform } from "@wavyn/core/shared/Platform";

import { type Channels, MODERATED_PLATFORMS } from "@/shared/Profile";

const REFRESH_MS = 60_000;

/**
 * En qué plataformas puede usar la cuenta el texto a voz del directo (/say): quien emite elige en Wavyn - APP si sus
 * moderadores pueden. Se comprueba cada minuto mientras se ve la página.
 */
export default function useTtsPlatforms(channels: Channels): readonly Platform[] {
    const params = new URLSearchParams(
        MODERATED_PLATFORMS.flatMap(platform => {
            const id = channels[platform]?.id;

            return id ? [[platform, id]] : [];
        })
    ).toString();

    const [found, setFound] = useState<{ params: string; platforms: Platform[] }>({ params, platforms: [] });

    useEffect(() => {
        if (!params) return;

        let closed = false;

        async function refresh() {
            if (document.hidden) return;

            try {
                const { platforms } = await apiRequest<{ platforms: Platform[] }>(`/api/chat/tts?${params}`);
                if (!closed) setFound({ params, platforms });
            } catch (error) {
                console.warn("[TTS] No se pudo comprobar si se puede usar:", error);
                if (!closed) setFound({ params, platforms: [] });
            }
        }

        void refresh();

        const timer = setInterval(() => void refresh(), REFRESH_MS);
        document.addEventListener("visibilitychange", refresh);

        return () => {
            closed = true;
            clearInterval(timer);
            document.removeEventListener("visibilitychange", refresh);
        };
    }, [params]);

    // Lo de los canales anteriores no vale para los nuevos
    return found.params === params ? found.platforms : [];
}
