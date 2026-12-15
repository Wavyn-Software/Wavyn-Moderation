// src/components/MultiChat/MultiChatPanel.tsx

import { AnimatePresence, motion } from "framer-motion";
import { ArrowDown, Broom, Check, MessageSquareText, Pause, Pin, PinOff, Wrench, WrenchOff, X } from "lucide-react";
import { useState } from "react";

import ChannelList from "@/components/Accounts/ChannelList";
import SimpleIconComponent from "@/components/Icons/SimpleIconComponent";
import PageHeader from "@/components/Layout/PageHeader";
import ChatComposer from "@/components/MultiChat/ChatComposer";
import { PinModal, ReasonModal, TimeoutModal } from "@/components/MultiChat/ModerationModals";
import MultiChatMessage from "@/components/MultiChat/MultiChatMessage";
import PlatformBadge from "@/components/MultiChat/PlatformBadge";
import ReplyBar from "@/components/MultiChat/ReplyBar";
import { useAutoModDecision, useChatModeration, useChatReply, usePinnedMessage } from "@/components/MultiChat/useMultiChatActions";
import HeaderToggle from "@/components/Panel/HeaderToggle";
import PanelSection from "@/components/Panel/PanelSection";
import useChatScrollPause from "@/hooks/useChatScrollPause";
import useEnabledPlatforms from "@/hooks/useEnabledPlatforms";
import useLiveChat from "@/hooks/useLiveChat";
import useProfile from "@/hooks/useProfile";
import useStableCallback from "@/hooks/useStableCallback";
import useTooltip from "@/hooks/useTooltip";
import type { ChatState, ChatStatus } from "@/lib/chat/connection";
import { PROVIDER_ICONS, providerStyle } from "@/lib/providers";
import type { ChatMessage } from "@/shared/ChatMessage";
import { PLATFORM_LABELS, Platform } from "@/shared/Platform";
import type { Profile } from "@/shared/Profile";

const STATE_LABELS: Record<ChatState, string> = {
    connecting: "Conectando...",
    online: "Conectado",
    offline: "Sin directo",
    error: "Error"
};

function PausedStatus({
    reason,
    countdown,
    animationKey
}: Readonly<{ reason: string | null; countdown: number; animationKey: number }>) {
    if (reason === "temporary_cursor") {
        return (
            <>
                <span className="multi-chat-panel__cursor-count">
                    <svg
                        key={animationKey}
                        className="multi-chat-panel__cursor-count-ring"
                        viewBox="0 0 20 20"
                        aria-hidden="true"
                    >
                        <circle
                            className="multi-chat-panel__cursor-count-ring-bg"
                            cx="10"
                            cy="10"
                            r="8"
                        />
                        <circle
                            className="multi-chat-panel__cursor-count-ring-progress"
                            cx="10"
                            cy="10"
                            r="8"
                        />
                    </svg>

                    <span className="multi-chat-panel__cursor-count-value">{countdown}</span>
                </span>

                <span className="multi-chat-panel__scroll-paused-label">Chat pausado por el cursor del ratón</span>
            </>
        );
    }

    if (reason === "scroll" || reason === "cursor") {
        return (
            <>
                <Pause
                    size={12}
                    fill="#a5b0c2"
                />

                <span className="multi-chat-panel__scroll-paused-label">
                    {reason === "scroll" ? "Chat pausado por el desplazamiento" : "Chat pausado por el cursor del ratón"}
                </span>
            </>
        );
    }

    return null;
}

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
    const tooltip = useTooltip();

    const [profile, setProfile] = useProfile(initialProfile);
    const { channels } = profile;

    const [enabled, setEnabled] = useEnabledPlatforms();
    const { messages, statuses, heldMessages, resolveHeld, remove, removeByUserId, clear } = useLiveChat(channels, enabled);

    const [showConfiguration, setShowConfiguration] = useState(false);

    /** Con la cuenta vinculada y su conexión en vigor. */
    const isConnected = (platform: Platform) =>
        channels[platform] !== null && !profile.accounts.some(({ provider, needsReconnect }) => provider === platform && needsReconnect);

    const canPinTwitch = isConnected(Platform.Twitch);

    const { pinned, pinModal, setPinModal, pinLoading, confirmPin, unpin } = usePinnedMessage(
        canPinTwitch ? (channels.twitch?.id ?? null) : null
    );
    const { replyTo, setReplyTo, replySending, sendReply } = useChatReply(channels);
    const { resolvingAutoModId, resolveAutoModMessage } = useAutoModDecision(channels.twitch?.id ?? "", resolveHeld);
    const { modal, modalLoading, handleModerate, confirmModal, closeModal } = useChatModeration({
        channels,
        remove,
        removeByUserId,
        onAction: () => tooltip.hide()
    });

    const scroll = useChatScrollPause(messages, heldMessages, showConfiguration);

    // Las funciones de los mensajes no cambian: así solo se dibujan los nuevos.
    const anchor = useStableCallback(tooltip.anchor);
    const onModerate = useStableCallback(handleModerate);
    const onMouseEnter = useStableCallback(scroll.handleMessageMouseEnter);
    const onMouseLeave = useStableCallback(scroll.handleMessageMouseLeave);
    const onReply = useStableCallback((message: ChatMessage) => {
        tooltip.hide();
        setReplyTo(message);
    });
    const onPin = useStableCallback((message: ChatMessage) => {
        tooltip.hide();
        setPinModal({ message });
    });

    const platforms = Object.values(Platform);
    const linked = platforms.filter(platform => channels[platform]);

    return (
        <main className="panel panel--page multi-chat-panel">
            <div className="panel__page-header">
                <PageHeader
                    title="Multi Chat"
                    actions={
                        <>
                            {linked.map(platform => {
                                const status = statuses[platform];

                                return (
                                    <button
                                        key={platform}
                                        type="button"
                                        className={`chat-platform ${enabled[platform] ? "chat-platform--active" : ""}`}
                                        style={providerStyle(platform)}
                                        aria-pressed={enabled[platform]}
                                        aria-label={`Chat de ${PLATFORM_LABELS[platform]}`}
                                        title={`${PLATFORM_LABELS[platform]}: ${
                                            status ? (status.error ?? STATE_LABELS[status.state]) : "oculto"
                                        }`}
                                        onClick={() => setEnabled(platform, !enabled[platform])}
                                    >
                                        <SimpleIconComponent
                                            icon={PROVIDER_ICONS[platform]}
                                            color="currentColor"
                                            size={15}
                                        />
                                        {status && <span className={`chat-platform__dot chat-platform__dot--${status.state}`} />}
                                    </button>
                                );
                            })}

                            {canPinTwitch && (
                                <button
                                    type="button"
                                    className="panel-button"
                                    title="Enviar un mensaje nuevo al chat de Twitch y fijarlo"
                                    onClick={() => setPinModal({})}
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

            {pinned && (
                <div
                    className="multi-chat-panel__pinned"
                    role="status"
                >
                    <Pin size={15} />

                    <div className="multi-chat-panel__pinned-content">
                        <span>
                            <strong>{pinned.senderName}:</strong> {pinned.text}
                        </span>

                        <small>
                            Fijado en Twitch ·{" "}
                            {pinned.endsAt
                                ? `hasta las ${new Date(pinned.endsAt).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}`
                                : "hasta el final del directo"}
                        </small>
                    </div>

                    <button
                        type="button"
                        onClick={() => void unpin()}
                    >
                        <PinOff size={13} />
                        Desfijar
                    </button>
                </div>
            )}

            <div className="multi-chat-panel__chat-wrapper">
                <div
                    ref={scroll.chatRef}
                    className="multi-chat-panel__chat"
                    onScroll={scroll.handleChatScroll}
                >
                    {messages.length === 0 && heldMessages.length === 0 && (
                        <div className="multi-chat-panel__empty">
                            <MessageSquareText size={28} />
                            <strong>{linked.length > 0 ? "Esperando mensajes" : "No hay ningún chat"}</strong>
                            <span>
                                {linked.length > 0
                                    ? "Los mensajes de las plataformas activas aparecerán aquí."
                                    : "Vincula tu cuenta de Twitch, Kick o YouTube desde el inicio."}
                            </span>
                        </div>
                    )}

                    <AnimatePresence initial={false}>
                        {messages.map(message => (
                            <MultiChatMessage
                                key={message.id}
                                message={message}
                                tooltip={anchor}
                                onModerate={onModerate}
                                onReply={isConnected(message.platform) ? onReply : undefined}
                                onPin={canPinTwitch ? onPin : undefined}
                                onMouseEnter={onMouseEnter}
                                onMouseLeave={onMouseLeave}
                            />
                        ))}

                        {heldMessages.map(message => (
                            <motion.div
                                key={`automod-${message.id}`}
                                layout="position"
                                initial={{ opacity: 0, y: 8 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -8 }}
                                className="multi-chat-panel__message multi-chat-panel__message--automod"
                            >
                                <div className="multi-chat-panel__message-content">
                                    <div className="multi-chat-panel__author">
                                        <PlatformBadge platform={Platform.Twitch} />
                                        <strong className="multi-chat-panel__author-name">{message.user.displayName}:</strong>
                                        <span className="multi-chat-panel__automod-label">Retenido por AutoMod</span>
                                    </div>

                                    <div className="multi-chat-panel__message-text">{message.message}</div>

                                    <div className="multi-chat-panel__automod-actions">
                                        <button
                                            type="button"
                                            onClick={() => void resolveAutoModMessage(message, "ALLOW")}
                                            disabled={resolvingAutoModId !== null}
                                        >
                                            <Check size={14} /> Aprobar
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => void resolveAutoModMessage(message, "DENY")}
                                            disabled={resolvingAutoModId !== null}
                                        >
                                            <X size={14} /> Denegar
                                        </button>
                                    </div>
                                </div>
                            </motion.div>
                        ))}
                    </AnimatePresence>
                </div>

                {scroll.chatPaused && (
                    <button
                        type="button"
                        className="multi-chat-panel__scroll-paused"
                        onClick={() => scroll.scrollToBottom(true)}
                    >
                        <span className="multi-chat-panel__scroll-paused-status">
                            <PausedStatus
                                reason={scroll.pausedReason}
                                countdown={scroll.cursorCountdown}
                                animationKey={scroll.cursorAnimationKey}
                            />

                            {scroll.hasNewMessages && (
                                <span className="multi-chat-panel__scroll-paused-count">{scroll.newMessagesCount} mensajes nuevos</span>
                            )}
                        </span>

                        <span className="multi-chat-panel__scroll-paused-hover">
                            <ArrowDown size={12} />
                            <span>Desplazarse al final del chat</span>
                        </span>
                    </button>
                )}
            </div>

            {replyTo ? (
                <ReplyBar
                    message={replyTo}
                    sending={replySending}
                    onSend={text => void sendReply(text)}
                    onCancel={() => setReplyTo(null)}
                />
            ) : (
                <ChatComposer
                    channels={channels}
                    isAvailable={isConnected}
                />
            )}

            {modal && (modal.action === "ban" || modal.action === "warn") && (
                <ReasonModal
                    kind={modal.action}
                    message={modal.message}
                    loading={modalLoading}
                    onClose={closeModal}
                    onConfirm={reason => void confirmModal(reason)}
                />
            )}

            {modal?.action === "timeout" && (
                <TimeoutModal
                    message={modal.message}
                    loading={modalLoading}
                    onClose={closeModal}
                    onConfirm={seconds => void confirmModal(seconds)}
                />
            )}

            {pinModal && (
                <PinModal
                    message={pinModal.message}
                    loading={pinLoading}
                    onClose={() => setPinModal(null)}
                    onConfirm={(durationSeconds, text) => void confirmPin(durationSeconds, text)}
                />
            )}

            {tooltip.portal}
        </main>
    );
}
