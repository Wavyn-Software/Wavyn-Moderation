// src/components/MultiChat/MultiChatMessage.tsx

import { motion } from "framer-motion";
import { memo } from "react";
import { AlertTriangle, Ban, Clock, CornerUpLeft, type LucideIcon, Pin, Trash2 } from "lucide-react";

import PlatformBadge from "@/components/MultiChat/PlatformBadge";
import SourceLogo from "@/components/MultiChat/SourceLogo";
import { CHAT_EVENT_ICONS } from "@/lib/eventIcons";

import { canModerate, type ModerationAction } from "@/services/ChatModerationService";
import { canPin } from "@/services/ChatPinService";

import type { ChatMessage } from "@wavyn/core/shared/ChatMessage";

import { getAuthorColor } from "@wavyn/core/lib/colors";

const PANEL_BACKGROUND = "#0f141c";

const ACTIONS: { action: ModerationAction; icon: LucideIcon; label: string; userAction: boolean }[] = [
    { action: "ban", icon: Ban, label: "Banear a", userAction: true },
    { action: "timeout", icon: Clock, label: "Dar timeout a", userAction: true },
    { action: "warn", icon: AlertTriangle, label: "Advertir a", userAction: true },
    { action: "deleteMessage", icon: Trash2, label: "Eliminar mensaje de", userAction: false }
];

/** Un moderador no puede actuar sobre el dueño del canal ni sobre otros moderadores. */
export const isProtected = ({ isBroadcaster, isModerator }: ChatMessage, isOwner: boolean): boolean =>
    Boolean(isBroadcaster || (isModerator && !isOwner));

export const MESSAGE_ANIMATION = {
    layout: "position" as const,
    initial: { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: -8 },
    transition: {
        opacity: { duration: 0.15 },
        y: { duration: 0.2, ease: "easeOut" as const },
        layout: { duration: 0.22, ease: "easeOut" as const }
    }
};

interface Props {
    message: ChatMessage;
    /** Con la cuenta del dueño del canal, no con la de un moderador. */
    isOwner: boolean;
    /** El mensaje es de la propia cuenta. */
    isSelf: boolean;
    tooltip: (text: string) => object;
    onModerate: (action: ModerationAction, message: ChatMessage) => void;
    /** Fijar el mensaje en el chat (solo en las plataformas que lo permiten). */
    onPin?: (message: ChatMessage) => void;
    /** Responder al mensaje. */
    onReply?: (message: ChatMessage) => void;
    /** Ver la ficha de su autor. */
    onOpenUser: (message: ChatMessage) => void;
    onMouseEnter: (messageId: string) => void;
    onMouseLeave: (messageId: string) => void;
}

/**
 * Mensaje del chat. Con `memo`: en un chat rápido solo se dibujan los mensajes nuevos, no los 300 (las funciones que recibe
 * no cambian entre renders).
 */
function MultiChatMessage({
    message,
    isOwner,
    isSelf,
    tooltip,
    onModerate,
    onPin,
    onReply,
    onOpenUser,
    onMouseEnter,
    onMouseLeave
}: Readonly<Props>) {
    const name = message.user.displayName;

    const { event } = message;
    const EventIcon = event ? CHAT_EVENT_ICONS[event.kind] : null;

    // Un aviso sin mensaje del usuario (una suscripción sin texto) es solo la línea del aviso.
    const showMessage = !message.system || Boolean(message.fragments?.length);

    // Los avisos con mensaje del usuario (un canje con texto, una renovación, KICKs...) se pueden moderar como un mensaje:
    // banear, timeout, advertir y eliminar (lo quita también de los overlays). No se pueden responder ni fijar.
    // Los propios se pueden borrar siempre.
    const actions = ACTIONS.filter(({ action, userAction }) => {
        if (message.system && (!showMessage || (userAction && !message.user.id))) return false;

        const allowed = !isProtected(message, isOwner) || (!userAction && (isOwner || isSelf));

        return allowed && canModerate(message.platform, action);
    });

    return (
        <motion.div
            {...MESSAGE_ANIMATION}
            className={`multi-chat-panel__message ${event ? `multi-chat-panel__message--event multi-chat-panel__message--${event.kind}` : ""}`}
            onMouseEnter={() => onMouseEnter(message.id)}
            onMouseLeave={() => onMouseLeave(message.id)}
        >
            <div className="multi-chat-panel__message-content">
                {event && EventIcon && (
                    <div className="multi-chat-panel__event">
                        <EventIcon size={14} />

                        {message.system && <PlatformBadge platform={message.platform} />}

                        <span className="multi-chat-panel__event-text">{event.text}</span>
                    </div>
                )}

                {showMessage && (
                    <>
                        <div className="multi-chat-panel__author">
                            <div className="multi-chat-panel__message-moderation">
                                {actions.map(({ action, icon: Icon, label }) => (
                                    <button
                                        key={action}
                                        className="multi-chat-panel__message-moderation-button"
                                        type="button"
                                        {...tooltip(`${label} ${name}`)}
                                        onClick={() => onModerate(action, message)}
                                    >
                                        <Icon size={15} />
                                    </button>
                                ))}

                                {onReply && !message.system && (
                                    <button
                                        className="multi-chat-panel__message-moderation-button"
                                        type="button"
                                        {...tooltip(`Responder a ${name}`)}
                                        onClick={() => onReply(message)}
                                    >
                                        <CornerUpLeft size={15} />
                                    </button>
                                )}

                                {onPin && !message.system && canPin(message.platform) && (
                                    <button
                                        className="multi-chat-panel__message-moderation-button"
                                        type="button"
                                        {...tooltip(`Fijar mensaje de ${name}`)}
                                        onClick={() => onPin(message)}
                                    >
                                        <Pin size={15} />
                                    </button>
                                )}
                            </div>

                            {/* En los avisos el icono de la plataforma ya está en la línea del aviso. */}
                            {!message.system && <PlatformBadge platform={message.platform} />}

                            {message.source && (
                                <span {...tooltip(`Chat compartido: mensaje del canal de ${message.source.displayName}`)}>
                                    <SourceLogo
                                        platform={message.platform}
                                        source={message.source}
                                    />
                                </span>
                            )}

                            <div className="multi-chat-panel__separator" />

                            {message.badges?.map(badge =>
                                badge.imageUrl ? (
                                    <img
                                        key={badge.id}
                                        src={badge.imageUrl}
                                        alt=""
                                        className="multi-chat-panel__badge"
                                    />
                                ) : null
                            )}

                            <button
                                type="button"
                                className="multi-chat-panel__author-name"
                                style={{ color: getAuthorColor(message.user.color ?? "#000000", PANEL_BACKGROUND) }}
                                {...tooltip(`Ver la ficha de ${name}`)}
                                onClick={() => onOpenUser(message)}
                            >
                                {name}:
                            </button>
                        </div>

                        <div className="multi-chat-panel__message-text">
                            {message.fragments?.map((fragment, index) => {
                                const key = `${fragment.id}-${index}`;

                                switch (fragment.type) {
                                    case "text":
                                        return (
                                            <span
                                                key={key}
                                                className="multi-chat-panel__fragment"
                                            >
                                                {fragment.text}
                                            </span>
                                        );

                                    case "emote":
                                        return (
                                            <img
                                                key={key}
                                                className="multi-chat-panel__fragment multi-chat-panel__fragment--emote"
                                                src={fragment.imageUrl}
                                                alt={fragment.text}
                                                title={fragment.text}
                                            />
                                        );

                                    case "link":
                                        return (
                                            <a
                                                key={key}
                                                className="multi-chat-panel__fragment multi-chat-panel__fragment--link"
                                                href={fragment.url}
                                                target="_blank"
                                                rel="noopener noreferrer nofollow"
                                            >
                                                {fragment.text}
                                            </a>
                                        );

                                    default:
                                        return null;
                                }
                            })}
                        </div>
                    </>
                )}
            </div>
        </motion.div>
    );
}

export default memo(MultiChatMessage);
