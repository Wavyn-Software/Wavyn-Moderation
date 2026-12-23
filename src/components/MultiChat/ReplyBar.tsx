// src/components/MultiChat/ReplyBar.tsx

import { CornerUpLeft, SendHorizontal, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import PlatformBadge from "@/components/MultiChat/PlatformBadge";

import { getReplyMaxLength } from "@/services/ChatReplyService";

import type { ChatMessage } from "@wavyn/core/shared/ChatMessage";
import { Platform } from "@wavyn/core/shared/Platform";

interface Props {
    message: ChatMessage;
    sending: boolean;
    onSend: (text: string) => void;
    onCancel: () => void;
}

/**
 * Barra fija bajo el chat para responder a un mensaje.
 * Enter envía, Escape cancela.
 */
export default function ReplyBar({ message, sending, onSend, onCancel }: Readonly<Props>) {
    const [text, setText] = useState("");

    const inputRef = useRef<HTMLInputElement>(null);

    const maxLength = getReplyMaxLength(message);
    const quoted = message.fragments?.map(fragment => fragment.text ?? "").join("") ?? "";

    // Al cambiar de mensaje, se limpia el texto y se enfoca el campo.
    useEffect(() => {
        setText("");
        inputRef.current?.focus();
    }, [message.id]);

    function send() {
        if (!text.trim() || sending) return;

        onSend(text.trim());
    }

    return (
        <div className="multi-chat-panel__reply">
            <div className="multi-chat-panel__reply-quote">
                <CornerUpLeft size={14} />

                <PlatformBadge platform={message.platform} />

                <span>
                    Respondiendo a <strong>{message.user.displayName}</strong>
                    {quoted && <>: {quoted}</>}
                </span>

                <button
                    type="button"
                    aria-label="Cancelar respuesta"
                    title="Cancelar (Esc)"
                    onClick={onCancel}
                    disabled={sending}
                >
                    <X size={14} />
                </button>
            </div>

            <form
                className="multi-chat-panel__reply-form"
                onSubmit={event => {
                    event.preventDefault();
                    send();
                }}
            >
                <input
                    ref={inputRef}
                    className="panel-input"
                    value={text}
                    maxLength={maxLength}
                    placeholder={
                        message.platform === Platform.YouTube
                            ? `YouTube no tiene respuestas: se enviará como @${message.user.displayName.replace(/^@/, "")}`
                            : "Escribe tu respuesta..."
                    }
                    disabled={sending}
                    onChange={event => setText(event.target.value)}
                    onKeyDown={event => {
                        if (event.key === "Escape") onCancel();
                    }}
                />

                <button
                    type="submit"
                    className="panel-button panel-button--primary"
                    disabled={sending || !text.trim()}
                >
                    <SendHorizontal size={14} />
                    {sending ? "Enviando..." : "Responder"}
                </button>
            </form>
        </div>
    );
}
