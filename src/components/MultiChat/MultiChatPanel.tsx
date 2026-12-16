// src/components/MultiChat/MultiChatPanel.tsx

import { Broom, Pin, Wrench, WrenchOff } from "lucide-react";
import { useState } from "react";

import ChannelList from "@/components/Accounts/ChannelList";
import PageHeader from "@/components/Layout/PageHeader";
import ChatView from "@/components/MultiChat/ChatView";
import PlatformToggles, { STATE_LABELS } from "@/components/MultiChat/PlatformToggles";
import { usePinnedMessage } from "@/components/MultiChat/useMultiChatActions";
import HeaderToggle from "@/components/Panel/HeaderToggle";
import PanelSection from "@/components/Panel/PanelSection";
import useChatScrollPause from "@/hooks/useChatScrollPause";
import useEnabledPlatforms from "@/hooks/useEnabledPlatforms";
import useLiveChat from "@/hooks/useLiveChat";
import useProfile from "@/hooks/useProfile";
import type { ChatStatus } from "@/lib/chat/connection";
import { Platform } from "@/shared/Platform";
import type { Profile } from "@/shared/Profile";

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

    const [showConfiguration, setShowConfiguration] = useState(false);

    /** Con la cuenta vinculada y su conexión en vigor. */
    const isConnected = (platform: Platform) =>
        channels[platform] !== null &&
        !profile.accounts.some(({ provider, needsReconnect }) => provider === platform && needsReconnect);

    const canPinTwitch = isConnected(Platform.Twitch);

    const pin = usePinnedMessage(canPinTwitch ? (channels.twitch?.id ?? null) : null);
    const scroll = useChatScrollPause(chat.messages, chat.heldMessages, showConfiguration);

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

                            {canPinTwitch && (
                                <button
                                    type="button"
                                    className="panel-button"
                                    title="Enviar un mensaje nuevo al chat de Twitch y fijarlo"
                                    onClick={() => pin.setPinModal({})}
                                >
                                    <Pin size={14} />
                                    Fijar mensaje
                                </button>
                            )}

                            <HeaderToggle
                                active={showConfiguration}
                                activeLabel="Configuración"
                                inactiveLabel="Configuración"
                                activeIcon={Wrench}
                                inactiveIcon={WrenchOff}
                                title={showConfiguration ? "Ocultar configuración" : "Mostrar configuración"}
                                onToggle={() => {
                                    scroll.rememberBottom();
                                    setShowConfiguration(current => !current);
                                }}
                            />
                        </>
                    }
                />
            </div>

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
