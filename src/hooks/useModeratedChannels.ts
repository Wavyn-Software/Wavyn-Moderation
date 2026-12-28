// src/hooks/useModeratedChannels.ts

import { useEffect, useState } from "react";

import { apiRequest } from "@wavyn/core/lib/api";
import { Platform } from "@wavyn/core/shared/Platform";
import { t } from "@wavyn/core/i18n";
import type { Channel } from "@/shared/Profile";

/** Los canales de Twitch que modera la cuenta, y qué decir mientras no hay ninguno. */
export default function useModeratedChannels(platform: Platform, linked = true) {
    const [channels, setChannels] = useState<Channel[]>([]);
    const [message, setMessage] = useState(t("moderation.moderatedChannels.lookingForTheChannelsYouModerate"));

    useEffect(() => {
        if (platform !== Platform.Twitch || !linked) return;

        let closed = false;

        apiRequest<Channel[]>("/api/twitch/channels").then(
            result => {
                if (closed) return;

                setChannels(result);
                setMessage(result.length > 0 ? "" : t("moderation.moderatedChannels.youArentAModeratorOfAny"));
            },
            error => {
                console.warn("[Twitch] No se pudieron cargar los canales que moderas:", error);
                if (!closed) setMessage(t("moderation.moderatedChannels.couldntLoadTheChannelsYouModerate"));
            }
        );

        return () => {
            closed = true;
        };
    }, [platform, linked]);

    return { channels, message };
}
