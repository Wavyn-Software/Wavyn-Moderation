// src/components/MultiChat/useMultiChatActions.ts

import {
    useAutoModDecision as useCoreAutoModDecision,
    useChatModeration as useCoreChatModeration,
    useChatReply as useCoreChatReply,
    usePinnedMessage as useCorePinnedMessage
} from "@wavyn/core/components/MultiChat/useMultiChatActions";
import type { ChatMessage } from "@wavyn/core/shared/ChatMessage";
import { Platform } from "@wavyn/core/shared/Platform";

import { moderate } from "@/services/ChatModerationService";
import { getPinnedMessage, pinMessage, unpinMessage } from "@/services/ChatPinService";
import { replyToMessage } from "@/services/ChatReplyService";
import type { Channels } from "@/shared/Profile";

/*
 * Las acciones del Multi Chat (de Wavyn-Core) en el canal que se está viendo.
 */

/** Mensaje fijado del chat de Twitch; sin `channelId`, no se puede fijar. */
export function usePinnedMessage(channelId: string | null) {
    return useCorePinnedMessage(channelId, {
        get: () => getPinnedMessage(channelId ?? ""),
        pin: (message, durationSeconds) => pinMessage(channelId ?? "", message, durationSeconds),
        unpin: messageId => unpinMessage(channelId ?? "", messageId)
    });
}

/** Responder a un mensaje del chat. */
export function useChatReply(channels: Channels) {
    return useCoreChatReply((message, text) => replyToMessage(channels[message.platform]?.id ?? "", message, text));
}

/** Aprobar o rechazar los mensajes de Twitch retenidos por AutoMod. */
export function useAutoModDecision(channelId: string, onResolved: (messageId: string) => void) {
    return useCoreAutoModDecision(
        (message, decision) => moderate(Platform.Twitch, channelId, { action: "automod", messageId: message.id, decision }),
        onResolved
    );
}

interface ModerationOptions {
    channels: Channels;
    remove(messageId: string): void;
    removeByUserId(platform: Platform, userId: string): void;
    /** Se llama antes de abrir un modal o borrar (p. ej. para ocultar el tooltip). */
    onAction?(): void;
    onDeleted?(message: ChatMessage): void;
}

/** Moderación de mensajes en el canal de cada plataforma. */
export function useChatModeration({ channels, ...options }: ModerationOptions) {
    return useCoreChatModeration({
        ...options,
        moderate: (platform, request) => moderate(platform, channels[platform]?.id ?? "", request)
    });
}
