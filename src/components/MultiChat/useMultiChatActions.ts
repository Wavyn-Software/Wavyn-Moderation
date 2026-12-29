// src/components/MultiChat/useMultiChatActions.ts

import {
    useAutoModDecision as useCoreAutoModDecision,
    usePinnedMessage as useCorePinnedMessage
} from "@wavyn/core/components/MultiChat/useMultiChatActions";
import { Platform } from "@wavyn/core/shared/Platform";

import { moderate } from "@/services/ChatModerationService";
import { getPinnedMessage, pinMessage, unpinMessage } from "@/services/ChatPinService";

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

/** Aprobar o rechazar los mensajes de Twitch retenidos por AutoMod. */
export function useAutoModDecision(channelId: string, onResolved: (messageId: string) => void) {
    return useCoreAutoModDecision(
        (message, decision) => moderate(Platform.Twitch, channelId, { action: "automod", messageId: message.id, decision }),
        onResolved
    );
}
