// src/components/MultiChat/ChatView.tsx

import { AnimatePresence, motion } from "framer-motion";
import { ArrowDown, Check, MessageSquareText, Pause, Pin, PinOff, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import ChatComposer from "@wavyn/core/components/MultiChat/ChatComposer";
import CommandReply, { type CommandReplyEntry } from "@wavyn/core/components/MultiChat/CommandReply";
import { PinModal, ReasonModal, TimeoutModal } from "@wavyn/core/components/MultiChat/ModerationModals";
import MultiChatMessage, { isProtected } from "@wavyn/core/components/MultiChat/MultiChatMessage";
import PlatformBadge from "@wavyn/core/components/MultiChat/PlatformBadge";
import ReplyBar from "@wavyn/core/components/MultiChat/ReplyBar";
import UserCard from "@wavyn/core/components/MultiChat/UserCard";
import { formatDate, t } from "@wavyn/core/i18n";
import {
    useAutoModDecision,
    useChatModeration,
    useChatReply,
    type usePinnedMessage
} from "@/components/MultiChat/useMultiChatActions";
import useUserCard from "@/components/MultiChat/useUserCard";
import type useChatScrollPause from "@wavyn/core/hooks/useChatScrollPause";
import type useLiveChat from "@/hooks/useLiveChat";
import useStableCallback from "@/hooks/useStableCallback";
import useTooltip from "@wavyn/core/hooks/useTooltip";
import type { Chatter } from "@wavyn/core/lib/chat/chatSuggestions";
import { runChatCommand } from "@/services/ChatCommandService";
import { sendChatMessage } from "@/services/ChatSendService";
import { signInUrl } from "@/lib/providers";
import { canModerate } from "@wavyn/core/lib/chat/moderation";
import type { ChatMessage } from "@wavyn/core/shared/ChatMessage";
import { Platform } from "@wavyn/core/shared/Platform";
import type { Channels, LinkedAccount } from "@/shared/Profile";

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

                <span className="multi-chat-panel__scroll-paused-label">{t("chatView.chatPausedByTheMousePointer")}</span>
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
                    {reason === "scroll" ? t("chatView.chatPausedByScrolling") : t("chatView.chatPausedByTheMousePointer")}
                </span>
            </>
        );
    }

    return null;
}

/** Las respuestas a comandos que se guardan en el chat. */
const MAX_COMMAND_REPLIES = 20;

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

/** Los mensajes del chat con sus acciones de moderación y el campo para escribir. */
export default function ChatView({
    channels,
    chat,
    pin,
    scroll,
    isConnected,
    accounts,
    emptyMessage,
    onDeleted
}: Readonly<Props>) {
    const { messages, heldMessages, resolveHeld, remove, removeByUserId } = chat;

    // Quienes han escrito en cada chat, el más reciente primero: se sugieren al escribir @ y en los comandos.
    const chatters = useMemo(() => {
        const found = new Map<string, Chatter>();
        for (let index = messages.length - 1; index >= 0; index--) {
            const { platform, user, system } = messages[index];
            const key = `${platform}-${user?.username?.toLowerCase()}`;
            if (system || !user?.username || found.has(key)) continue;
            found.set(key, { name: user.username, platform, avatar: user.profileImageUrl || undefined });
        }
        return [...found.values()];
    }, [messages]);

    // Las respuestas a los comandos del campo: solo se ven aquí, no en el chat del directo
    const [commandReplies, setCommandReplies] = useState<CommandReplyEntry[]>([]);

    // Los mensajes y las respuestas a los comandos, en orden
    const timeline = useMemo(
        () =>
            [
                ...messages.map(message => ({ kind: "message" as const, message, timestamp: message.timestamp })),
                ...commandReplies.map(entry => ({ kind: "command" as const, entry, timestamp: entry.timestamp }))
            ].sort((a, b) => a.timestamp - b.timestamp),
        [messages, commandReplies]
    );

    // La respuesta a un comando se ve al momento, al final del chat
    const lastReply = commandReplies[commandReplies.length - 1]?.id;
    useEffect(() => {
        if (lastReply) requestAnimationFrame(() => scroll.scrollToBottom(true));
        // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al llegar una respuesta
    }, [lastReply]);

    const tooltip = useTooltip();

    const { replyTo, setReplyTo, replySending, sendReply } = useChatReply(channels);
    const { resolvingAutoModId, resolveAutoModMessage } = useAutoModDecision(channels.twitch?.id ?? "", resolveHeld);
    const { modal, modalLoading, handleModerate, confirmModal, closeModal } = useChatModeration({
        channels,
        remove,
        removeByUserId,
        onAction: () => tooltip.hide(),
        onDeleted
    });

    // Las funciones de los mensajes no cambian: así solo se dibujan los nuevos.
    const anchor = useStableCallback(tooltip.anchor);
    const onModerate = useStableCallback(handleModerate);
    const onMouseEnter = useStableCallback(scroll.handleMessageMouseEnter);
    const onMouseLeave = useStableCallback(scroll.handleMessageMouseLeave);
    const onReply = useStableCallback((message: ChatMessage) => {
        tooltip.hide();
        setReplyTo(message);
    });
    const userCard = useUserCard(channels);
    const onOpenUser = useStableCallback((message: ChatMessage) => {
        tooltip.hide();
        userCard.open(message);
    });
    const onPin = useStableCallback((message: ChatMessage) => {
        tooltip.hide();
        pin.setPinModal({ message });
    });

    const canPinTwitch = isConnected(Platform.Twitch);

    /** Lo que se puede hacer con el autor de un mensaje. */
    const getUserActions = (message: ChatMessage) =>
        message.user.id && !isProtected(message, channels[message.platform]?.own ?? false)
            ? (["warn", "timeout", "ban"] as const).filter(action => canModerate(message.platform, action))
            : [];

    return (
        <>
            {pin.pinned && (
                <div
                    className="multi-chat-panel__pinned"
                    role="status"
                >
                    <Pin size={15} />

                    <div className="multi-chat-panel__pinned-content">
                        <span>
                            <strong>{pin.pinned.senderName}:</strong> {pin.pinned.text}
                        </span>

                        <small>
                            {pin.pinned.endsAt
                                ? t("chatView.pinnedUntil", {
                                      time: formatDate(new Date(pin.pinned.endsAt), { hour: "2-digit", minute: "2-digit" })
                                  })
                                : t("chatView.pinnedUntilEnd")}
                        </small>
                    </div>

                    <button
                        type="button"
                        onClick={() => void pin.unpin()}
                    >
                        <PinOff size={13} />
                        {t("chatView.unpin")}
                    </button>
                </div>
            )}

            <div className="multi-chat-panel__chat-wrapper">
                <div
                    ref={scroll.chatRef}
                    className="multi-chat-panel__chat"
                    onScroll={scroll.handleChatScroll}
                >
                    {timeline.length === 0 && heldMessages.length === 0 && (
                        <div className="multi-chat-panel__empty">
                            <MessageSquareText size={28} />
                            <strong>{emptyMessage ? t("chatView.noChats") : t("chatView.waitingForMessages")}</strong>
                            <span>{emptyMessage ?? t("chatView.messagesFromTheActivePlatformsWill")}</span>
                        </div>
                    )}

                    <AnimatePresence initial={false}>
                        {timeline.map(item =>
                            item.kind === "command" ? (
                                <CommandReply
                                    key={item.entry.id}
                                    entry={item.entry}
                                    onOpenLink={url => window.open(url, "_blank", "noopener")}
                                />
                            ) : (
                                <MultiChatMessage
                                    key={item.message.id}
                                    message={item.message}
                                    isOwner={channels[item.message.platform]?.own ?? false}
                                    isSelf={accounts.some(
                                        ({ provider, id }) => provider === item.message.platform && id === item.message.user.id
                                    )}
                                    tooltip={anchor}
                                    onModerate={onModerate}
                                    onReply={isConnected(item.message.platform) ? onReply : undefined}
                                    onOpenUser={onOpenUser}
                                    onPin={canPinTwitch ? onPin : undefined}
                                    onMouseEnter={onMouseEnter}
                                    onMouseLeave={onMouseLeave}
                                />
                            )
                        )}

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
                                        <span className="multi-chat-panel__automod-label">{t("chatView.heldByAutoMod")}</span>
                                    </div>

                                    <div className="multi-chat-panel__message-text">{message.message}</div>

                                    <div className="multi-chat-panel__automod-actions">
                                        <button
                                            type="button"
                                            onClick={() => void resolveAutoModMessage(message, "ALLOW")}
                                            disabled={resolvingAutoModId !== null}
                                        >
                                            <Check size={14} /> {t("chatView.approve")}
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => void resolveAutoModMessage(message, "DENY")}
                                            disabled={resolvingAutoModId !== null}
                                        >
                                            <X size={14} /> {t("chatView.deny")}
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
                                <span className="multi-chat-panel__scroll-paused-count">
                                    {t("chatView.newMessages", { count: scroll.newMessagesCount })}
                                </span>
                            )}
                        </span>

                        <span className="multi-chat-panel__scroll-paused-hover">
                            <ArrowDown size={12} />
                            <span>{t("chatView.scrollToTheEndOfThe")}</span>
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
                    isAvailable={isConnected}
                    sendMessage={(platforms, text) => sendChatMessage(channels, platforms, text)}
                    runCommand={(platforms, command) => runChatCommand(channels, platforms, command)}
                    isOwnTarget={platforms => platforms.some(platform => channels[platform]?.own)}
                    openLink={url => window.open(url, "_blank", "noopener")}
                    openPage={url => window.open(url, "wavyn-platform", "popup,width=460,height=760")}
                    chatters={chatters}
                    onCommandResult={(command, results) =>
                        setCommandReplies(current => [
                            ...current.slice(-(MAX_COMMAND_REPLIES - 1)),
                            { id: `command-${Date.now()}`, timestamp: Date.now(), command, results }
                        ])
                    }
                    onPin={canPinTwitch ? text => pin.setPinModal({ text }) : undefined}
                />
            )}

            {userCard.message && (
                <UserCard
                    message={userCard.message}
                    info={userCard.info}
                    sanctions={userCard.sanctions}
                    messages={chat.getUserMessages(userCard.message.platform, userCard.message.user.id)}
                    actions={getUserActions(userCard.message)}
                    onAction={action => {
                        if (!userCard.message) return;

                        handleModerate(action, userCard.message);
                        userCard.close();
                    }}
                    reconnect={
                        userCard.info?.needsReconnect && (
                            <a href={signInUrl(Platform.Twitch)}>{t("moderation.chatModesModule.reconnectYourAccount")}</a>
                        )
                    }
                    onClose={userCard.close}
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

            {pin.pinModal && (
                <PinModal
                    message={pin.pinModal.message}
                    initialText={pin.pinModal.text}
                    loading={pin.pinLoading}
                    onClose={() => pin.setPinModal(null)}
                    onConfirm={(durationSeconds, text) => void pin.confirmPin(durationSeconds, text)}
                />
            )}

            {tooltip.portal}
        </>
    );
}
