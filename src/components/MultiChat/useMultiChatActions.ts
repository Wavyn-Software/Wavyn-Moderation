// src/components/MultiChat/useMultiChatActions.ts

import { useCallback, useEffect, useState } from "react";

import { useToast } from "@wavyn/core/toast/ToastContext";
import { moderate } from "@/services/ChatModerationService";
import { type ModerationAction } from "@wavyn/core/lib/chat/moderation";
import { getPinnedMessage, pinMessage, unpinMessage } from "@/services/ChatPinService";
import { type PinnedMessage } from "@wavyn/core/lib/chat/pin";
import { replyToMessage } from "@/services/ChatReplyService";
import type { AutoModMessage } from "@wavyn/core/shared/AutoModMessage";
import type { ChatMessage } from "@wavyn/core/shared/ChatMessage";
import { PLATFORM_LABELS, Platform } from "@wavyn/core/shared/Platform";
import type { Channels } from "@/shared/Profile";

/*
 * Acciones del Multi Chat, separadas por responsabilidad. Todas avisan con un toast cuando la acción falla y se aplican
 * en el canal que se está viendo.
 */

function errorMessage(error: unknown, fallback: string) {
    return error instanceof Error ? error.message : fallback;
}

/**
 * Mensaje fijado del chat de Twitch; sin `channelId`, no se puede fijar. `pinModal.message` = fijar un mensaje del chat;
 * sin mensaje = escribir uno nuevo que se envía y se fija.
 */
export function usePinnedMessage(channelId: string | null) {
    const toast = useToast();

    const [pinModal, setPinModal] = useState<{ message?: ChatMessage; text?: string } | null>(null);
    const [pinLoading, setPinLoading] = useState(false);
    const [pinned, setPinned] = useState<PinnedMessage | null>(null);

    const refreshPinned = useCallback(async () => {
        if (!channelId) return;

        try {
            setPinned(await getPinnedMessage(channelId));
        } catch (error) {
            // No es crítico: solo deja de mostrarse el aviso.
            setPinned(null);
            console.warn("[MultiChat] No se pudo obtener el mensaje fijado:", error);
        }
    }, [channelId]);

    useEffect(() => {
        void refreshPinned();

        return () => setPinned(null);
    }, [refreshPinned]);

    // Al caducar el mensaje fijado, se vuelve a consultar.
    useEffect(() => {
        if (!pinned?.endsAt) return;

        const remaining = new Date(pinned.endsAt).getTime() - Date.now();
        const timer = window.setTimeout(() => void refreshPinned(), Math.max(0, remaining) + 1000);

        return () => window.clearTimeout(timer);
    }, [pinned, refreshPinned]);

    async function confirmPin(durationSeconds: number | null, text?: string) {
        if (!pinModal || pinLoading || !channelId) return;

        setPinLoading(true);

        try {
            await pinMessage(
                channelId,
                pinModal.message ? { messageId: pinModal.message.id } : { text: text ?? "" },
                durationSeconds
            );

            toast.success({ title: "Mensaje fijado", message: "El mensaje se ha fijado en el chat de Twitch.", duration: 3000 });

            setPinModal(null);

            await refreshPinned();
        } catch (error) {
            console.error("[MultiChat] Error fijando el mensaje:", error);

            toast.error({ title: "No se pudo fijar el mensaje", message: errorMessage(error, "Error al fijar el mensaje.") });
        } finally {
            setPinLoading(false);
        }
    }

    async function unpin() {
        if (!pinned || !channelId) return;

        try {
            await unpinMessage(channelId, pinned.messageId);

            setPinned(null);
        } catch (error) {
            console.error("[MultiChat] Error desfijando el mensaje:", error);

            toast.error({
                title: "No se pudo desfijar el mensaje",
                message: errorMessage(error, "Error al desfijar el mensaje.")
            });
        }
    }

    return { pinned, pinModal, setPinModal, pinLoading, confirmPin, unpin };
}

/** Responder a un mensaje del chat. */
export function useChatReply(channels: Channels) {
    const toast = useToast();

    const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
    const [replySending, setReplySending] = useState(false);

    async function sendReply(text: string) {
        if (!replyTo || replySending) return;

        setReplySending(true);

        try {
            await replyToMessage(channels[replyTo.platform]?.id ?? "", replyTo, text);

            setReplyTo(null);
        } catch (error) {
            console.error("[MultiChat] Error respondiendo al mensaje:", error);

            toast.error({ title: "No se pudo enviar la respuesta", message: errorMessage(error, "Error al responder.") });
        } finally {
            setReplySending(false);
        }
    }

    return { replyTo, setReplyTo, replySending, sendReply };
}

/** Aprobar o rechazar los mensajes de Twitch retenidos por AutoMod. */
export function useAutoModDecision(channelId: string, onResolved: (messageId: string) => void) {
    const toast = useToast();

    const [resolvingAutoModId, setResolvingAutoModId] = useState<string | null>(null);

    async function resolveAutoModMessage(message: AutoModMessage, decision: "ALLOW" | "DENY") {
        if (resolvingAutoModId) return;

        setResolvingAutoModId(message.id);

        try {
            await moderate(Platform.Twitch, channelId, { action: "automod", messageId: message.id, decision });

            onResolved(message.id);
        } catch (error) {
            console.error("[MultiChat] Error resolviendo mensaje de AutoMod:", error);

            toast.error({
                title: decision === "ALLOW" ? "No se pudo aprobar el mensaje" : "No se pudo rechazar el mensaje",
                message: errorMessage(error, "Error de AutoMod.")
            });
        } finally {
            setResolvingAutoModId(null);
        }
    }

    return { resolvingAutoModId, resolveAutoModMessage };
}

type ModalAction = Exclude<ModerationAction, "deleteMessage">;

interface ModerationOptions {
    channels: Channels;
    remove(messageId: string): void;
    removeByUserId(platform: Platform, userId: string): void;
    /** Se llama antes de abrir un modal o borrar (p. ej. para ocultar el tooltip). */
    onAction?(): void;
    onDeleted?(message: ChatMessage): void;
}

/**
 * Moderación de mensajes: borrar directamente o, para timeout/ban/aviso,
 * pedir los datos en un modal.
 */
export function useChatModeration({ channels, remove, removeByUserId, onAction, onDeleted }: ModerationOptions) {
    const toast = useToast();

    const [modal, setModal] = useState<{ action: ModalAction; message: ChatMessage } | null>(null);
    const [modalLoading, setModalLoading] = useState(false);

    const channelId = (platform: Platform) => channels[platform]?.id ?? "";

    async function deleteMessage(message: ChatMessage) {
        try {
            await moderate(message.platform, channelId(message.platform), { action: "deleteMessage", messageId: message.id });

            // Kick no avisa de los mensajes borrados y YouTube tarda: se quita ya.
            remove(message.id);
            onDeleted?.(message);
        } catch (error) {
            console.error("[MultiChat] Error eliminando mensaje:", error);

            toast.error({
                title: "No se pudo eliminar el mensaje",
                message: errorMessage(error, `No se pudo eliminar el mensaje de ${PLATFORM_LABELS[message.platform]}.`)
            });
        }
    }

    function handleModerate(action: ModerationAction, message: ChatMessage) {
        onAction?.();

        if (action === "deleteMessage") {
            void deleteMessage(message);
            return;
        }

        setModal({ action, message });
    }

    async function confirmModal(value: string | number) {
        if (!modal || modalLoading) return;

        const { action, message } = modal;
        const { platform } = message;
        const userId = message.user.id;

        setModalLoading(true);

        try {
            if (action === "timeout") {
                await moderate(platform, channelId(platform), { action, userId, duration: Number(value) });
            } else if (action === "warn") {
                await moderate(platform, channelId(platform), { action, userId, reason: String(value) });
            } else {
                await moderate(platform, channelId(platform), { action, userId, reason: String(value) || undefined });
            }

            if (action === "warn") {
                toast.success({
                    title: "Advertencia enviada",
                    message: `${message.user.displayName} ha recibido la advertencia.`
                });
            } else {
                removeByUserId(platform, userId);
            }

            setModal(null);
        } catch (error) {
            console.error(`[MultiChat] Error aplicando ${action}:`, error);

            toast.error({ title: "No se pudo completar la acción", message: errorMessage(error, "Error de moderación.") });
        } finally {
            setModalLoading(false);
        }
    }

    const closeModal = () => setModal(null);

    return { modal, modalLoading, handleModerate, confirmModal, closeModal };
}
