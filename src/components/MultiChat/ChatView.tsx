// src/components/MultiChat/ChatView.tsx

import CoreChatView from "@wavyn/core/components/MultiChat/ChatView";
import { t } from "@wavyn/core/i18n";
import type useChatScrollPause from "@wavyn/core/hooks/useChatScrollPause";
import { apiRequest } from "@wavyn/core/lib/api";
import { loadChatEmotes, type PlatformEmotes } from "@wavyn/core/lib/chat/emotes";
import type { ViewerInfo } from "@wavyn/core/lib/chat/userCard";
import type { ChatMessage } from "@wavyn/core/shared/ChatMessage";
import { Platform } from "@wavyn/core/shared/Platform";

import type { usePinnedMessage } from "@/components/MultiChat/useMultiChatActions";
import type useLiveChat from "@/hooks/useLiveChat";
import { fetchModerationLog } from "@/hooks/useModerationLog";
import useTtsPlatforms from "@/hooks/useTtsPlatforms";
import { signInUrl } from "@/lib/providers";
import { runChatCommand } from "@/services/ChatCommandService";
import { moderate } from "@/services/ChatModerationService";
import { replyToMessage } from "@/services/ChatReplyService";
import { sendChatMessage } from "@/services/ChatSendService";
import { type Channels, isModeratedPlatform, type LinkedAccount, MODERATED_PLATFORMS } from "@/shared/Profile";

interface Props {
    channels: Channels;
    chat: ReturnType<typeof useLiveChat>;
    pin: ReturnType<typeof usePinnedMessage>;
    scroll: ReturnType<typeof useChatScrollPause>;
    /** Con la cuenta vinculada y su conexión en vigor: se puede escribir y responder. */
    isConnected: (platform: Platform) => boolean;
    accounts: LinkedAccount[];
    /** Por qué no hay ningún chat que leer. */
    emptyMessage?: string;
    /** Se ha borrado un mensaje desde aquí. */
    onDeleted?: (message: ChatMessage) => void;
}

/**
 * El chat de Twitch, donde están los puntos del usuario en el canal. Con esta marca, la aplicación lo abre en una ventana
 * suya y no en el navegador (desktop/src/window.rs).
 */
const pointsUrl = (login: string) => `https://www.twitch.tv/popout/${encodeURIComponent(login)}/chat?popout=#wavyn-points`;

/** El chat (de Wavyn-Core) con las acciones en el canal de cada plataforma. */
export default function ChatView({ channels, chat, isConnected, accounts, ...props }: Readonly<Props>) {
    const channelId = (platform: Platform) => channels[platform]?.id ?? "";
    const ttsPlatforms = useTtsPlatforms(channels);

    /** Los datos del usuario en el canal. */
    async function loadUserInfo({ platform, user }: ChatMessage): Promise<ViewerInfo> {
        const channel = isModeratedPlatform(platform) && channels[platform];
        if (!channel) return {};

        const params = new URLSearchParams({
            platform,
            channelId: channel.id,
            channel: channel.login,
            userId: user.id,
            username: user.username
        });

        return apiRequest<ViewerInfo>(`/api/viewer?${params}`);
    }

    /** Sus sanciones, del historial de moderación. */
    async function loadUserSanctions({ platform, user }: ChatMessage) {
        const channel = isModeratedPlatform(platform) && channels[platform];
        if (!channel) return [];

        return (await fetchModerationLog({ [platform]: channel }, { targetId: user.id })).entries;
    }

    return (
        <CoreChatView
            {...props}
            messages={chat.messages}
            heldMessages={chat.heldMessages}
            remove={chat.remove}
            removeByUserId={chat.removeByUserId}
            resolveHeld={chat.resolveHeld}
            canReply={isConnected}
            canPin={isConnected(Platform.Twitch)}
            isOwner={platform => channels[platform]?.own ?? false}
            isSelf={({ platform, user }) => accounts.some(({ provider, id }) => provider === platform && id === user.id)}
            actions={{
                reply: (message, text) => replyToMessage(channelId(message.platform), message, text),
                moderate: (platform, request) => moderate(platform, channelId(platform), request),
                decideAutoMod: (message, decision) =>
                    moderate(Platform.Twitch, channelId(Platform.Twitch), { action: "automod", messageId: message.id, decision }),
                loadUserInfo,
                loadUserSanctions
            }}
            userMessages={chat.getUserMessages}
            userReconnect={<a href={signInUrl(Platform.Twitch)}>{t("moderation.chatModesModule.reconnectYourAccount")}</a>}
            composer={{
                stateId: MODERATED_PLATFORMS.filter(platform => channels[platform]).join("-"),
                sendMessage: (platforms, text) => sendChatMessage(channels, platforms, text),
                // /say, solo a los canales donde se puede usar
                runCommand: (platforms, command, text) =>
                    runChatCommand(
                        channels,
                        command.kind === "say" ? platforms.filter(platform => ttsPlatforms.includes(platform)) : platforms,
                        command,
                        text
                    ),
                disabledCommands: platforms => ({
                    say: platforms.some(platform => ttsPlatforms.includes(platform))
                        ? undefined
                        : t("moderation.chat.sayUnavailable")
                }),
                isOwnTarget: platforms => platforms.some(platform => channels[platform]?.own),
                // En el canal propio no hay puntos que canjear
                onPoints:
                    channels.twitch && !channels.twitch.own
                        ? () => window.open(pointsUrl(channels.twitch?.login ?? ""), "wavyn-points", "popup,width=420,height=760")
                        : undefined,
                openLink: url => window.open(url, "_blank", "noopener"),
                loadEmotes: platforms =>
                    loadChatEmotes({
                        channels: Object.fromEntries(platforms.map(platform => [platform, channels[platform]?.id])),
                        loadTwitch: id =>
                            apiRequest<PlatformEmotes>(`/api/twitch/emotes?${new URLSearchParams({ channelId: id })}`),
                        loadKick: () =>
                            apiRequest<PlatformEmotes>(
                                `/api/kick/emotes?${new URLSearchParams({ channel: channels[Platform.Kick]?.login ?? "" })}`
                            )
                    }),
                openPage: url => window.open(url, "wavyn-platform", "popup,width=460,height=760")
            }}
        />
    );
}
