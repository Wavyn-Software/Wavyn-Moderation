// src/hooks/useModeratedChannels.ts

import { useEffect, useState } from "react";

import { apiRequest } from "@wavyn/core/lib/api";
import { Platform } from "@wavyn/core/shared/Platform";
import type { Channel } from "@/shared/Profile";

/** Los canales de Twitch que modera la cuenta, y qué decir mientras no hay ninguno. */
export default function useModeratedChannels(platform: Platform, linked = true) {
    const [channels, setChannels] = useState<Channel[]>([]);
    const [message, setMessage] = useState("Buscando los canales que moderas...");

    useEffect(() => {
        if (platform !== Platform.Twitch || !linked) return;

        let closed = false;

        apiRequest<Channel[]>("/api/twitch/channels").then(
            result => {
                if (closed) return;

                setChannels(result);
                setMessage(result.length > 0 ? "" : "No eres moderador de ningún otro canal de Twitch.");
            },
            error => {
                console.warn("[Twitch] No se pudieron cargar los canales que moderas:", error);
                if (!closed)
                    setMessage("No se han podido cargar los canales que moderas. Recarga la página para intentarlo de nuevo.");
            }
        );

        return () => {
            closed = true;
        };
    }, [platform, linked]);

    return { channels, message };
}
