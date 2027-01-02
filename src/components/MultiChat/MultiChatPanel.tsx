// src/components/MultiChat/MultiChatPanel.tsx

import { Broom, Radio, Wrench, WrenchOff } from "lucide-react";
import { useState } from "react";

import { t } from "@wavyn/core/i18n";
import { openPage } from "@wavyn/core/lib/platformPages";
import ChannelList from "@/components/Accounts/ChannelList";
import PageHeader from "@wavyn/core/components/Layout/PageHeader";
import ChatView from "@/components/MultiChat/ChatView";
import KickRewardsSection from "@wavyn/core/components/MultiChat/KickRewardsSection";
import { ChannelViewersSection, useChannelViewers } from "@/components/MultiChat/ChannelViewers";
import ViewersButton from "@wavyn/core/components/MultiChat/ViewersButton";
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
import { TUTORIALS } from "@/lib/tutorials";

function ConnectionIndicator({ status }: Readonly<{ status: ChatStatus | undefined }>) {
    const modifier = status?.state === "online" ? "online" : status?.state === "connecting" ? "pending" : "";

    return (
        <span className={`connection-indicator ${modifier && `connection-indicator--${modifier}`}`}>
            <span className="status-dot" />
            <span className="connection-indicator__text">{status ? STATE_LABELS[status.state] : t("fields.hidden")}</span>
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
    const [openSection, setOpenSection] = useState<"configuration" | "stream" | "viewers" | null>(null);
    const showConfiguration = openSection === "configuration";
    const showStream = openSection === "stream";
    const showViewers = openSection === "viewers";

    const viewers = useChannelViewers(channels);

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
                    tutorial={TUTORIALS.chat}
                    titleExtra={
                        <ViewersButton
                            viewers={viewers}
                            active={showViewers}
                            onToggle={() => {
                                scroll.rememberBottom();
                                setOpenSection(current => (current === "viewers" ? null : "viewers"));
                            }}
                        />
                    }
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
                                activeLabel={t("moderation.moderationPage.stream")}
                                inactiveLabel={t("moderation.moderationPage.stream")}
                                activeIcon={Radio}
                                inactiveIcon={Radio}
                                title={
                                    showStream
                                        ? t("moderation.multiChatPanel.hideTheStreamInformation")
                                        : t("moderation.multiChatPanel.changeTheStreamTitleAndCategory")
                                }
                                onToggle={() => {
                                    scroll.rememberBottom();
                                    setOpenSection(current => (current === "stream" ? null : "stream"));
                                }}
                            />

                            <HeaderToggle
                                active={showConfiguration}
                                activeLabel={t("moderation.multiChatPanel.settings")}
                                inactiveLabel={t("moderation.multiChatPanel.settings")}
                                activeIcon={Wrench}
                                inactiveIcon={WrenchOff}
                                title={
                                    showConfiguration
                                        ? t("moderation.multiChatPanel.hideSettings")
                                        : t("moderation.multiChatPanel.showSettings")
                                }
                                onToggle={() => {
                                    scroll.rememberBottom();
                                    setOpenSection(current => (current === "configuration" ? null : "configuration"));
                                }}
                            />
                        </>
                    }
                />
            </div>

            {showViewers && (
                <div className="panel__body panel__body--collapsible">
                    <ChannelViewersSection
                        channels={channels}
                        viewers={viewers}
                        messages={chat.messages}
                    />
                </div>
            )}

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
                            openLink={openPage}
                            updateMethod="PUT"
                            reconnect={() => (
                                <a
                                    className="panel-button"
                                    href={signInUrl(Platform.Kick)}
                                >
                                    {t("moderation.chatModesModule.reconnectYourAccount")}
                                </a>
                            )}
                        />
                    )}
                </div>
            )}

            {showConfiguration && (
                <div className="panel__body panel__body--collapsible">
                    <PanelSection
                        title={t("moderation.multiChatPanel.channels")}
                        description={t("moderation.multiChatPanel.theChannelModeratedOnEachPlatform")}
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
                            <strong>{t("moderation.multiChatPanel.clearChat")}</strong>
                            <small>{t("moderation.multiChatPanel.thisDoesntDeleteTheMessagesFrom")}</small>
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
                emptyMessage={linked.length > 0 ? undefined : t("moderation.multiChatPanel.linkYourTwitchKickOrYouTube")}
            />
        </main>
    );
}
