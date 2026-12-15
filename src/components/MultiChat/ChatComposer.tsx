// src/components/MultiChat/ChatComposer.tsx

import { SendHorizontal } from "lucide-react";
import { type CSSProperties, type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { siKick, siTwitch, type SimpleIcon } from "simple-icons";

import SimpleIconComponent from "@/components/Icons/SimpleIconComponent";
import { useToast } from "@/components/Toast/ToastContext";

import { SEND_MAX_LENGTH, SEND_PLATFORMS, sendChatMessage, type SendPlatform } from "@/services/ChatSendService";

import { Platform } from "@/shared/Platform";
import type { Channels } from "@/shared/Profile";

const PLATFORM_INFO: Record<SendPlatform, { label: string; icon: SimpleIcon; color: string }> = {
    [Platform.Twitch]: { label: "Twitch", icon: siTwitch, color: `#${siTwitch.hex}` },
    [Platform.Kick]: { label: "Kick", icon: siKick, color: `#${siKick.hex}` }
};

/** Altura máxima del campo antes de mostrar scroll (unas 4 líneas). */
const MAX_HEIGHT = 96;

interface Props {
    channels: Channels;
    /** Si la cuenta de cada plataforma está conectada y puede escribir. */
    isAvailable: (platform: SendPlatform) => boolean;
}

/** Quita los saltos de línea: el mensaje se envía en una sola línea. */
function singleLine(value: string) {
    return value.replace(/[\r\n]+/g, " ");
}

/**
 * Campo fijo bajo el chat para enviar un mensaje a los chats seleccionados.
 * Enter envía; no se permiten saltos de línea.
 */
export default function ChatComposer({ channels, isAvailable }: Readonly<Props>) {
    const toast = useToast();

    const [text, setText] = useState("");
    const [sending, setSending] = useState(false);
    const [selected, setSelected] = useState<Record<SendPlatform, boolean>>({
        [Platform.Twitch]: true,
        [Platform.Kick]: true
    });

    const textareaRef = useRef<HTMLTextAreaElement>(null);

    const targets = SEND_PLATFORMS.filter(platform => selected[platform] && isAvailable(platform));
    const canSend = !sending && text.trim().length > 0 && targets.length > 0;

    // El campo crece con el texto hasta MAX_HEIGHT.
    useLayoutEffect(() => {
        const textarea = textareaRef.current;
        if (!textarea) return;

        textarea.style.height = "auto";
        textarea.style.height = `${Math.min(textarea.scrollHeight, MAX_HEIGHT)}px`;
    }, [text]);

    // Al terminar de enviar, se devuelve el foco al campo.
    useEffect(() => {
        if (!sending) textareaRef.current?.focus({ preventScroll: true });
    }, [sending]);

    async function send() {
        if (!canSend) return;

        const message = text.trim();

        setSending(true);

        try {
            const results = await sendChatMessage(channels, targets, message);
            const failed = results.filter(result => !result.success);

            if (failed.length < results.length) {
                setText("");
            }

            for (const result of failed) {
                const label = PLATFORM_INFO[result.platform as SendPlatform]?.label ?? result.platform;

                toast.error({ title: `No se pudo enviar a ${label}`, message: result.error ?? "Error al enviar el mensaje." });
            }
        } catch (error) {
            console.error("[MultiChatPanel] Error enviando el mensaje:", error);

            toast.error({
                title: "No se pudo enviar el mensaje",
                message: error instanceof Error ? error.message : "Error al enviar el mensaje."
            });
        } finally {
            setSending(false);
        }
    }

    function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
        // Enter (con o sin Shift) nunca inserta un salto de línea.
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void send();
        }
    }

    const placeholder =
        targets.length > 0
            ? `Enviar mensaje a ${targets.map(platform => PLATFORM_INFO[platform].label).join(" y ")}...`
            : SEND_PLATFORMS.some(isAvailable)
              ? "Selecciona al menos un chat"
              : "Conecta la cuenta de Twitch o Kick para escribir";

    return (
        <form
            className="multi-chat-panel__composer"
            onSubmit={event => {
                event.preventDefault();
                void send();
            }}
        >
            <div className="multi-chat-panel__composer-platforms">
                {SEND_PLATFORMS.map(platform => {
                    const info = PLATFORM_INFO[platform];
                    const available = isAvailable(platform);
                    const active = available && selected[platform];

                    return (
                        <button
                            key={platform}
                            type="button"
                            className={`multi-chat-panel__composer-toggle${active ? " multi-chat-panel__composer-toggle--active" : ""}`}
                            style={{ "--platform-color": info.color } as CSSProperties}
                            aria-pressed={active}
                            aria-label={`Enviar a ${info.label}`}
                            title={
                                available
                                    ? `${active ? "Desactivar" : "Activar"} envío a ${info.label}`
                                    : `Conecta la cuenta de ${info.label} para escribir en su chat`
                            }
                            disabled={!available || sending}
                            onClick={() => setSelected(current => ({ ...current, [platform]: !current[platform] }))}
                        >
                            <SimpleIconComponent
                                icon={info.icon}
                                color={active ? info.color : "currentColor"}
                                size={14}
                            />
                        </button>
                    );
                })}
            </div>

            <textarea
                ref={textareaRef}
                className="panel-input multi-chat-panel__composer-input"
                rows={1}
                value={text}
                maxLength={SEND_MAX_LENGTH}
                placeholder={placeholder}
                disabled={sending}
                onChange={event => setText(singleLine(event.target.value))}
                onKeyDown={handleKeyDown}
            />

            <button
                type="submit"
                className="multi-chat-panel__composer-send"
                aria-label="Enviar mensaje"
                title="Enviar mensaje (Enter)"
                disabled={!canSend}
            >
                <SendHorizontal size={14} />
            </button>
        </form>
    );
}
