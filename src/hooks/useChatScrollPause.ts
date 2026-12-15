// src/hooks/useChatScrollPause.ts

import { useEffect, useLayoutEffect, useRef, useState } from "react";

export type PausedReason = "scroll" | "temporary_cursor" | "cursor" | null;

const BOTTOM_THRESHOLD = 4;
const CURSOR_PAUSE_MS = 5000;

/**
 * Gestiona el auto-scroll de una lista de mensajes y su pausa
 * cuando el usuario se desplaza o deja el cursor sobre un mensaje.
 *
 * @param messages  Elementos de la lista.
 * @param extra     Elementos adicionales al final de la lista.
 * @param layoutKey Valor que, al cambiar, altera el tamaño del contenedor.
 */
export default function useChatScrollPause(messages: readonly unknown[], extra: readonly unknown[], layoutKey: unknown) {
    const messageCount = messages.length + extra.length;

    const chatRef = useRef<HTMLDivElement>(null);
    const isProgrammaticScrollRef = useRef(false);

    const [chatPaused, setChatPaused] = useState(false);
    const [hasNewMessages, setHasNewMessages] = useState(false);
    const [newMessagesCount, setNewMessagesCount] = useState(0);
    const [pausedReason, setPausedReason] = useState<PausedReason>(null);

    const [cursorCountdown, setCursorCountdown] = useState(0);
    const [cursorAnimationKey, setCursorAnimationKey] = useState(0);

    const cursorPauseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const cursorCountdownIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const hoveredMessageRef = useRef<string | null>(null);
    const pendingMouseLeaveRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const previousMessageCountRef = useRef(messageCount);
    const wasAtBottomBeforeLayoutRef = useRef(false);

    function resume() {
        setChatPaused(false);
        setHasNewMessages(false);
        setNewMessagesCount(0);
        setPausedReason(null);
    }

    function isAtBottom() {
        const chat = chatRef.current;

        if (!chat) {
            return true;
        }

        return chat.scrollHeight - chat.scrollTop - chat.clientHeight <= BOTTOM_THRESHOLD;
    }

    function scrollToBottom(smooth = true) {
        const chat = chatRef.current;

        if (!chat) {
            return;
        }

        isProgrammaticScrollRef.current = true;

        chat.scrollTo({ top: chat.scrollHeight, behavior: smooth ? "smooth" : "auto" });

        if (!smooth) {
            isProgrammaticScrollRef.current = false;
            resume();
            return;
        }

        const startTime = performance.now();

        const waitForBottom = () => {
            if (!chatRef.current) {
                isProgrammaticScrollRef.current = false;
                return;
            }

            if (isAtBottom() || performance.now() - startTime >= 1000) {
                isProgrammaticScrollRef.current = false;
                resume();
                return;
            }

            requestAnimationFrame(waitForBottom);
        };

        requestAnimationFrame(waitForBottom);
    }

    function clearCursorPause() {
        if (cursorPauseTimeoutRef.current) {
            clearTimeout(cursorPauseTimeoutRef.current);
            cursorPauseTimeoutRef.current = null;
        }

        if (cursorCountdownIntervalRef.current) {
            clearInterval(cursorCountdownIntervalRef.current);
            cursorCountdownIntervalRef.current = null;
        }

        setCursorCountdown(0);
    }

    function handleMessageMouseEnter(messageId: string) {
        if (pausedReason === "cursor" || pausedReason === "scroll") return;

        hoveredMessageRef.current = messageId;

        clearCursorPause();

        // Nueva animación del círculo
        setCursorAnimationKey(current => current + 1);

        // Pausar inmediatamente por hover
        setChatPaused(true);
        setPausedReason("temporary_cursor");
        setCursorCountdown(CURSOR_PAUSE_MS / 1000);

        const startTime = Date.now();

        cursorCountdownIntervalRef.current = setInterval(() => {
            const remaining = Math.max(0, CURSOR_PAUSE_MS - (Date.now() - startTime));

            setCursorCountdown(Math.ceil(remaining / 1000));

            if (remaining <= 0) {
                if (cursorCountdownIntervalRef.current) {
                    clearInterval(cursorCountdownIntervalRef.current);
                    cursorCountdownIntervalRef.current = null;
                }

                setCursorCountdown(0);
                setPausedReason("cursor");
            }
        }, 100);

        cursorPauseTimeoutRef.current = setTimeout(() => {
            setPausedReason("cursor");
            setCursorCountdown(0);
        }, CURSOR_PAUSE_MS);
    }

    function handleMessageMouseLeave(messageId: string) {
        // No cancelamos inmediatamente: primero damos oportunidad
        // al siguiente mouseenter de cancelar este leave.
        if (pendingMouseLeaveRef.current) {
            clearTimeout(pendingMouseLeaveRef.current);
        }

        pendingMouseLeaveRef.current = setTimeout(() => {
            pendingMouseLeaveRef.current = null;

            // Si ya estamos sobre otro mensaje, este leave pertenecía
            // al mensaje anterior y no debe hacer nada.
            if (hoveredMessageRef.current !== messageId) {
                return;
            }

            hoveredMessageRef.current = null;

            if (pausedReason === "temporary_cursor") {
                clearCursorPause();

                setChatPaused(false);
                setPausedReason(null);

                requestAnimationFrame(() => scrollToBottom(true));

                return;
            }

            if (pausedReason === "cursor") {
                clearCursorPause();

                setChatPaused(true);
                setPausedReason("cursor");
            }
        }, 0);
    }

    function handleChatScroll() {
        if (isProgrammaticScrollRef.current) {
            return;
        }

        if (isAtBottom()) {
            resume();
        } else {
            setChatPaused(true);
            setPausedReason("scroll");
        }
    }

    /**
     * Debe llamarse antes de cambiar `layoutKey` para conservar
     * la posición al final si ya estaba ahí.
     */
    function rememberBottom() {
        wasAtBottomBeforeLayoutRef.current = isAtBottom();
    }

    useLayoutEffect(() => {
        const chat = chatRef.current;

        if (!wasAtBottomBeforeLayoutRef.current || !chat) {
            return;
        }

        chat.scrollTop = chat.scrollHeight;

        wasAtBottomBeforeLayoutRef.current = false;
    }, [layoutKey]);

    useEffect(() => {
        if (pausedReason !== null) {
            return;
        }

        requestAnimationFrame(() => {
            requestAnimationFrame(() => scrollToBottom(false));
        });
    }, [layoutKey]);

    useEffect(() => {
        const chat = chatRef.current;

        if (!chat) {
            return;
        }

        const previousCount = previousMessageCountRef.current;

        if (!chatPaused) {
            chat.scrollTop = chat.scrollHeight;

            setNewMessagesCount(0);
            setHasNewMessages(false);
        } else if (messageCount > previousCount) {
            setNewMessagesCount(current => current + messageCount - previousCount);
            setHasNewMessages(true);
        }

        previousMessageCountRef.current = messageCount;
    }, [messages, extra, chatPaused]);

    useEffect(() => {
        return () => {
            clearCursorPause();

            if (pendingMouseLeaveRef.current) {
                clearTimeout(pendingMouseLeaveRef.current);
            }
        };
    }, []);

    return {
        chatRef,
        chatPaused,
        pausedReason,
        hasNewMessages,
        newMessagesCount,
        cursorCountdown,
        cursorAnimationKey,
        scrollToBottom,
        rememberBottom,
        handleChatScroll,
        handleMessageMouseEnter,
        handleMessageMouseLeave
    };
}
