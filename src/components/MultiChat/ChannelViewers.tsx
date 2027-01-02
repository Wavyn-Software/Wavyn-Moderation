// src/components/MultiChat/ChannelViewers.tsx

import CoreViewersSection from "@wavyn/core/components/MultiChat/ViewersSection";
import { t } from "@wavyn/core/i18n";
import { openPage } from "@wavyn/core/lib/platformPages";
import useViewers from "@wavyn/core/hooks/useViewers";
import type { ChatMessage } from "@wavyn/core/shared/ChatMessage";
import { Platform } from "@wavyn/core/shared/Platform";
import type { Viewers } from "@wavyn/core/shared/PlatformViewers";

import { signInUrl } from "@/lib/providers";
import { usePlayingStream } from "@/lib/streamPlayer";
import type { Channels } from "@/shared/Profile";

/** Los espectadores de los canales del chat. Al pedirlos, la cuenta sale entre quienes los moderan ahora. */
export function useChannelViewers(channels: Channels) {
    const params = new URLSearchParams();
    const { stream } = usePlayingStream();

    for (const platform of Object.values(Platform)) {
        const channel = channels[platform];
        // El de YouTube no lleva id: siempre es el de la propia cuenta
        if (channel) params.set(platform, channel.id || "own");
    }

    if (channels.kick) params.set("kickLogin", channels.kick.login);
    // A quien ve el directo aquí ya lo cuenta la plataforma
    if (stream && channels[stream.platform]?.login === stream.channel.login) params.set("watching", stream.platform);

    return useViewers(`/api/viewers?${params}`);
}

interface Props {
    channels: Channels;
    viewers: Viewers | null;
    messages: readonly ChatMessage[];
}

/** Quién ve el directo (la lista de Wavyn-Core) en los canales del chat. */
export function ChannelViewersSection({ channels, viewers, messages }: Readonly<Props>) {
    return (
        <CoreViewersSection
            viewers={viewers}
            messages={messages}
            chattersUrl={`/api/twitch/chatters?${new URLSearchParams({ channelId: channels.twitch?.id ?? "" })}`}
            emptyText={t("moderation.viewers.noChannel")}
            reconnect={() => (
                <a
                    className="panel-button"
                    href={signInUrl(Platform.Twitch)}
                >
                    {t("moderation.chatModesModule.reconnectYourAccount")}
                </a>
            )}
            openLink={openPage}
        />
    );
}
