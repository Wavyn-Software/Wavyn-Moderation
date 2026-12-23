// src/components/MultiChat/useUserCard.ts

import { useCallback, useEffect, useState } from "react";

import { fetchModerationLog } from "@/hooks/useModerationLog";
import { apiRequest } from "@wavyn/core/lib/api";
import type { Sanction } from "@wavyn/core/lib/chat/userCard";
import type { ChatMessage } from "@wavyn/core/shared/ChatMessage";
import { type Channels, isModeratedPlatform } from "@/shared/Profile";
import type { ViewerInfo } from "@wavyn/core/lib/chat/userCard";

/** La ficha del usuario que se ha pulsado en el chat, con sus datos en el canal. */
export default function useUserCard(channels: Channels) {
    const [message, setMessage] = useState<ChatMessage | null>(null);
    const [info, setInfo] = useState<ViewerInfo | null>(null);
    const [sanctions, setSanctions] = useState<Sanction[] | null>(null);

    const channel = message && channels[message.platform];

    // Solo al abrirla: el canal se vuelve a crear en cada render.
    useEffect(() => {
        setInfo(null);
        setSanctions(null);

        if (!message || !channel || !isModeratedPlatform(message.platform)) return;

        const { platform, user } = message;
        let active = true;

        const params = new URLSearchParams({
            platform,
            channelId: channel.id,
            channel: channel.login,
            userId: user.id,
            username: user.username
        });

        // Cada parte por su lado: si una falla, la otra se ve igual.
        void apiRequest<ViewerInfo>(`/api/viewer?${params}`)
            .catch((error: unknown) => {
                console.warn("[MultiChat] No se pudieron cargar los datos del usuario:", error);

                return {};
            })
            .then(result => active && setInfo(result));

        void fetchModerationLog({ [platform]: channel }, { targetId: user.id })
            .then(({ entries }) => entries)
            .catch((error: unknown) => {
                console.warn("[MultiChat] No se pudieron cargar las sanciones del usuario:", error);

                return [];
            })
            .then(result => active && setSanctions(result));

        return () => {
            active = false;
        };
    }, [message]);

    return { message, info, sanctions, open: setMessage, close: useCallback(() => setMessage(null), []) };
}
