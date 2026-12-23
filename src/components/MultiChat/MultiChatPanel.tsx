// src/components/MultiChat/MultiChatPanel.tsx

import { Broom, Radio, Wrench, WrenchOff } from "lucide-react";
import { useState } from "react";

import ChannelList from "@/components/Accounts/ChannelList";
import PageHeader from "@wavyn/core/components/Layout/PageHeader";
import ChatView from "@/components/MultiChat/ChatView";
import KickRewardsSection from "@wavyn/core/components/MultiChat/KickRewardsSection";
import PlatformToggles, { STATE_LABELS } from "@/components/MultiChat/PlatformToggles";
import StreamInfoSection from "@/components/MultiChat/StreamInfoSection";
import { usePinnedMessage } from "@/components/MultiChat/useMultiChatActions";
import HeaderToggle from "@wavyn/core/components/Panel/HeaderToggle";
import PanelSection from "@wavyn/core/components/Panel/PanelSection";
import useChatScrollPause from "@wavyn/core/hooks/useChatScrollPause";
import useEnabledPlatforms from "@/hooks/useEnabledPlatforms";
import useLiveChat from "@/hooks/useLiveChat";
import useProfile from "@/hooks/useProfile";
import type { ChatStatus } from "@/lib/chat/connection";
import { Platform } from "@wavyn/core/shared/Platform";
import type { Profile } from "@/shared/Profile";
import { signInUrl } from "@/lib/providers";

function ConnectionIndicator({ status }: Readonly<{ status: ChatStatus | undefined }>) {
    const modifier = status?.state === "online" ? "online" : status?.state === "connecting" ? "pending" : "";

    return (
        <span className={`connection-indicator ${modifier && `connection-indicator--${modifier}`}`}>
            <span className="status-dot" />
            <span className="connection-indicator__text">{status ? STATE_LABELS[status.state] : "Oculto"}</span>
        </span>
    );
}

export default function MultiChatPanel({ initialProfile }: Readonly<{ initialProfile: Profile }>) {
    const [profile, setProfile] = useProfile(initialProfile);
    const { channels } = profile;

    const [enabled, setEnabled] = useEnabledPlatforms();
    const chat = useLiveChat(channels, enabled);
    const { statuses, clear } = chat;

    /** Lo que está abierto sobre el chat: la configuración o el directo, de uno en uno. */
    const [openSection, setOpenSection] = useState<"configuration" | "stream" | null>(null);
    const showConfiguration = openSection === "configuration";
    const showStream = openSection === "stream";

    /** Con la cuenta vinculada y su conexión en vigor. */
    const isConnected = (platform: Platform) =>
        channels[platform] !== null &&
        !profile.accounts.some(({ provider, needsReconnect }) => provider === platform && needsReconnect);

    const canPinTwitch = isConnected(Platform.Twitch);

    const pin = usePinnedMessage(canPinTwitch ? (channels.twitch?.id ?? null) : null);
    const scroll = useChatScrollPause(chat.messages, chat.heldMessages, openSection !== null);

    const platforms = Object.values(Platform);
    const linked = platforms.filter(platform => channels[platform]);

    return (
        <main className="panel panel--page multi-chat-panel">
            <div className="panel__page-header">
                <PageHeader
                    title="Multi Chat"
                    actions={
                        <>
                            <PlatformToggles
                                platforms={linked}
                                enabled={enabled}
                                statuses={statuses}
                                onChange={setEnabled}
                            />

                            <HeaderToggle
                                active={showStream}
                                activeLabel="Directo"
                                inactiveLabel="Directo"
                                activeIcon={Radio}
                                inactiveIcon={Radio}
                                title={
                                    showStream
                                        ? "Ocultar la información del directo"
                                        : "Cambiar el título y la categoría del directo"
                                }
                                onToggle={() => {
                                    scroll.rememberBottom();
                                    setOpenSection(current => (current === "stream" ? null : "stream"));
                                }}
                            />

                            <HeaderToggle
                                active={showConfiguration}
                                activeLabel="Configuración"
                                inactiveLabel="Configuración"
                                activeIcon={Wrench}
                                inactiveIcon={WrenchOff}
                                title={showConfiguration ? "Ocultar configuración" : "Mostrar configuración"}
                                onToggle={() => {
                                    scroll.rememberBottom();
                                    setOpenSection(current => (current === "configuration" ? null : "configuration"));
                                }}
                            />
                        </>
                    }
                />
            </div>

            {showStream && (
                <div className="panel__body panel__body--collapsible">
                    <StreamInfoSection channels={channels} />

                    {channels.kick?.own && (
                        <KickRewardsSection
                            twitchLink={
                                channels.twitch?.own
                                    ? `https://dashboard.twitch.tv/u/${encodeURIComponent(channels.twitch.login)}/viewer-rewards/channel-points/rewards`
                                    : null
                            }
                            openLink={url => window.open(url, "_blank", "noopener")}
                            updateMethod="PUT"
                            reconnect={() => (
                                <a
                                    className="panel-button"
                                    href={signInUrl(Platform.Kick)}
                                >
                                    Vuelve a conectar tu cuenta
                                </a>
                            )}
                        />
                    )}
                </div>
            )}

            {showConfiguration && (
                <div className="panel__body panel__body--collapsible">
                    <PanelSection
                        title="Canales"
                        description="El canal que se modera en cada plataforma."
                    >
                        <ChannelList
                            profile={profile}
                            onChange={setProfile}
                            status={platform => <ConnectionIndicator status={statuses[platform]} />}
                            problem={platform => statuses[platform]?.error}
                        />
                    </PanelSection>

                    <button
                        type="button"
                        className="panel-danger-action"
                        onClick={clear}
                    >
                        <Broom size={16} />

                        <span className="panel-danger-action__text">
                            <strong>Limpiar chat</strong>
                            <small>Esto no elimina los mensajes del directo, solo los de esta página.</small>
                        </span>
                    </button>
                </div>
            )}

            <ChatView
                channels={channels}
                chat={chat}
                pin={pin}
                scroll={scroll}
                isConnected={isConnected}
                accounts={profile.accounts}
                emptyMessage={linked.length > 0 ? undefined : "Vincula tu cuenta de Twitch, Kick o YouTube desde tu perfil."}
            />
        </main>
    );
}
