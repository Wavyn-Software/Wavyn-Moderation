// src/components/MultiChat/useUserCard.ts

import useCoreUserCard from "@wavyn/core/components/MultiChat/useUserCard";
import { apiRequest } from "@wavyn/core/lib/api";
import type { ViewerInfo } from "@wavyn/core/lib/chat/userCard";
import type { ChatMessage } from "@wavyn/core/shared/ChatMessage";

import { fetchModerationLog } from "@/hooks/useModerationLog";
import { type Channels, isModeratedPlatform } from "@/shared/Profile";

/** La ficha del usuario (de Wavyn-Core) con sus datos en el canal: los datos y las sanciones, por separado. */
export default function useUserCard(channels: Channels) {
    const channelOf = (message: ChatMessage) => (isModeratedPlatform(message.platform) ? channels[message.platform] : undefined);

    return useCoreUserCard({
        async loadInfo(message) {
            const channel = channelOf(message);
            if (!channel) return {};

            const params = new URLSearchParams({
                platform: message.platform,
                channelId: channel.id,
                channel: channel.login,
                userId: message.user.id,
                username: message.user.username
            });

            return apiRequest<ViewerInfo>(`/api/viewer?${params}`);
        },
        async loadSanctions(message) {
            const channel = channelOf(message);
            if (!channel) return [];

            const { entries } = await fetchModerationLog({ [message.platform]: channel }, { targetId: message.user.id });

            return entries;
        }
    });
}
