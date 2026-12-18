// src/components/MultiChat/ChatComposer.tsx

import { Megaphone, Pin, SendHorizontal } from "lucide-react";
import { type CSSProperties, type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { siKick, siTwitch, type SimpleIcon } from "simple-icons";

import SimpleIconComponent from "@/components/Icons/SimpleIconComponent";
import { useToast } from "@/components/Toast/ToastContext";

import { apiRequest } from "@/lib/api";
import { runChatCommand } from "@/services/ChatCommandService";
import { SEND_MAX_LENGTH, SEND_PLATFORMS, sendChatMessage, type SendPlatform } from "@/services/ChatSendService";

import {
    ANNOUNCEMENT_COLORS,
    type ChatSuggestion,
    type Chatter,
    categoryQuery,
    categorySuggestions,
    commandPlatforms,
    getSuggestions,
    rememberSent,
    sentBefore
} from "@/lib/chat/chatSuggestions";
import { type AnnouncementColor, type CommandResult, isCommand } from "@/shared/ChatCommands";
import { Platform } from "@/shared/Platform";
import type { StreamCategory } from "@/shared/StreamInfo";
import type { Channels } from "@/shared/Profile";

/** Abre en una ventana aparte la página de la plataforma. */
function openPage(link: string) {
    window.open(link, "wavyn-platform", "popup,width=460,height=760");
}

const PLATFORM_INFO: Record<SendPlatform, { label: string; icon: SimpleIcon; color: string }> = {
    [Platform.Twitch]: { label: "Twitch", icon: siTwitch, color: `#${siTwitch.hex}` },
    [Platform.Kick]: { label: "Kick", icon: siKick, color: `#${siKick.hex}` }
};

/** Espera tras dejar de escribir antes de buscar las categorías. */
const CATEGORY_SEARCH_DELAY = 300;

/** Altura máxima del campo antes de mostrar scroll (unas 4 líneas). */
const MAX_HEIGHT = 96;

interface Props {
    channels: Channels;
    /** Si la cuenta de cada plataforma está conectada y puede escribir. */
    isAvailable: (platform: SendPlatform) => boolean;
    /** Abre el modal para fijar un mensaje nuevo con lo escrito (solo con Twitch conectado). */
    onPin?: (text: string) => void;
    /** Quienes han escrito en cada chat, el más reciente primero: se sugieren al escribir @ y en los comandos. */
    chatters?: readonly Chatter[];
    /**
     * Lo que ha hecho un comando en cada plataforma: el Multi Chat lo muestra como respuesta al comando (solo aquí, no
     * en el chat del directo). Sin él, se avisa con toasts.
     */
    onCommandResult?: (command: string, results: CommandResult[]) => void;
}

/** Quita los saltos de línea: el mensaje se envía en una sola línea. */
function singleLine(value: string) {
    return value.replace(/[\r\n]+/g, " ");
}

/**
 * Campo fijo bajo el chat para enviar un mensaje a los chats seleccionados.
 * Enter envía; no se permiten saltos de línea. Lo que empieza por / es un comando (/title, /slow...).
 */
export default function ChatComposer({ channels, isAvailable, onPin, chatters = [], onCommandResult }: Readonly<Props>) {
    const toast = useToast();

    const [text, setText] = useState("");
    const [sending, setSending] = useState(false);
    const [selected, setSelected] = useState<Record<SendPlatform, boolean>>({
        [Platform.Twitch]: true,
        [Platform.Kick]: true
    });

    const [highlighted, setHighlighted] = useState(0);
    const [suggestionsClosed, setSuggestionsClosed] = useState(false);
    // Modo anuncio (botón del megáfono): el texto se envía como /announcement con el color elegido
    const [announcing, setAnnouncing] = useState(false);
    const [announcementColor, setAnnouncementColor] = useState<AnnouncementColor>("primary");
    // Posiciones atrás en lo enviado al recorrerlo con ↑ y ↓; 0, escribiendo.
    const [historyBack, setHistoryBack] = useState(0);

    // El usuario elegido de la lista: un comando sobre él va solo a su plataforma
    const [pickedUser, setPickedUser] = useState<Chatter | null>(null);
    // Las categorías de /category en cada chat seleccionado
    const [categories, setCategories] = useState<Partial<Record<Platform, StreamCategory[]>>>({});

    const textareaRef = useRef<HTMLTextAreaElement>(null);

    const targets = SEND_PLATFORMS.filter(platform => selected[platform] && isAvailable(platform));
    const category = suggestionsClosed || announcing ? null : categoryQuery(text);
    const categoryTargets = targets.join(",");

    useEffect(() => {
        if (!category) {
            setCategories({});
            return;
        }

        let cancelled = false;
        const timer = window.setTimeout(() => {
            const platforms = categoryTargets.split(",").filter(Boolean) as Platform[];

            void Promise.all(
                platforms.map(platform =>
                    apiRequest<{ categories: StreamCategory[] }>(
                        `/api/stream-info/categories?platform=${platform}&q=${encodeURIComponent(category)}`
                    ).then(
                        ({ categories: found }) => [platform, found] as const,
                        () => [platform, []] as const
                    )
                )
            ).then(found => {
                if (!cancelled) setCategories(Object.fromEntries(found));
            });
        }, CATEGORY_SEARCH_DELAY);

        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [category, categoryTargets]);

    const suggestions =
        suggestionsClosed || announcing
            ? []
            : category !== null
              ? categorySuggestions(text, categories)
              : getSuggestions(text, chatters);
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

        if (announcing) {
            await runCommand(`/announcement ${announcementColor} ${message}`);
            return;
        }

        if (isCommand(message)) {
            await runCommand(message);
            return;
        }

        try {
            // "//texto" envía "/texto" como mensaje
            const results = await sendChatMessage(channels, targets, message.replace(/^\/\//, "/"));
            const failed = results.filter(result => !result.success);

            if (failed.length < results.length) {
                rememberSent(message);
                setText("");
                setHistoryBack(0);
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

    async function runCommand(command: string) {
        try {
            // Un comando sobre un usuario va solo a la plataforma donde está
            const results = await runChatCommand(channels, commandPlatforms(command, targets, chatters, pickedUser), command);

            if (results.some(result => result.success)) {
                if (!announcing) rememberSent(command);
                setText("");
                setHistoryBack(0);
            }

            if (onCommandResult) {
                onCommandResult(command, results);
                return;
            }

            for (const result of results) {
                const label = PLATFORM_INFO[result.platform as SendPlatform]?.label ?? result.platform;
                const link = result.link;

                if (result.success && link) {
                    // Lo creado tiene su página (un clip)
                    toast.success({
                        title: label,
                        message: result.message ?? "Hecho.",
                        actionLabel: "Abrir",
                        duration: 10_000,
                        onClick: () => window.open(link, "_blank", "noopener")
                    });
                } else if (result.success) {
                    toast.success({ title: label, message: result.message ?? "Hecho." });
                } else if (link) {
                    // Lo que la plataforma no deja hacer desde aquí se hace en su página. El navegador solo deja abrir
                    // ventanas al hacer clic: se abre desde el aviso.
                    toast.info({
                        title: label,
                        message: result.error ?? "Hazlo desde su página.",
                        actionLabel: "Abrir",
                        duration: 10_000,
                        onClick: () => openPage(link)
                    });
                } else {
                    toast.error({ title: `${label}: no se pudo`, message: result.error ?? "Error al ejecutar el comando." });
                }
            }
        } catch (error) {
            toast.error({
                title: "Comando no válido",
                message: error instanceof Error ? error.message : "No se pudo ejecutar el comando."
            });
        } finally {
            setSending(false);
        }
    }

    function complete(suggestion: ChatSuggestion) {
        setText(suggestion.apply);
        if (suggestion.user) setPickedUser(suggestion.user);
        // Tras el comando, se sugiere su argumento (el usuario, el color...)
        setSuggestionsClosed(Boolean(suggestion.close));
        setHighlighted(0);
        textareaRef.current?.focus();
    }

    function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
        if (suggestions.length > 0) {
            const current = suggestions[Math.min(highlighted, suggestions.length - 1)];

            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const step = event.key === "ArrowDown" ? 1 : -1;
                setHighlighted(index => (index + step + suggestions.length) % suggestions.length);
                return;
            }

            if (event.key === "Tab" || (event.key === "Enter" && current.apply.trim() !== text.trim())) {
                event.preventDefault();
                complete(current);
                return;
            }

            if (event.key === "Escape") {
                event.preventDefault();
                setSuggestionsClosed(true);
                return;
            }
        }

        // ↑ y ↓ recorren lo enviado, con el campo vacío o mientras se recorre.
        if ((event.key === "ArrowUp" || event.key === "ArrowDown") && (text === "" || historyBack > 0)) {
            const back = historyBack + (event.key === "ArrowUp" ? 1 : -1);
            const previous = back > 0 ? sentBefore(back) : "";

            if (previous !== undefined) {
                event.preventDefault();
                setHistoryBack(back);
                setText(previous);
                setSuggestionsClosed(true);
            }
            return;
        }

        // Enter (con o sin Shift) nunca inserta un salto de línea.
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void send();
        }
    }

    const placeholder =
        targets.length > 0
            ? announcing
                ? `Anuncio en ${targets.map(platform => PLATFORM_INFO[platform].label).join(" y ")}...`
                : `Enviar mensaje a ${targets.map(platform => PLATFORM_INFO[platform].label).join(" y ")}...`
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
            {suggestions.length > 0 && (
                <ul
                    className="multi-chat-panel__commands"
                    role="listbox"
                    aria-label="Sugerencias"
                >
                    {suggestions.map((suggestion, index) => (
                        <li
                            key={suggestion.key}
                            role="option"
                            aria-selected={index === highlighted}
                        >
                            <button
                                type="button"
                                className={`multi-chat-panel__command${index === highlighted ? " multi-chat-panel__command--active" : ""}`}
                                onMouseDown={event => event.preventDefault()}
                                onMouseEnter={() => setHighlighted(index)}
                                onClick={() => complete(suggestion)}
                            >
                                <span className="multi-chat-panel__command-name">
                                    {suggestion.swatch && (
                                        <span
                                            className="multi-chat-panel__command-swatch"
                                            style={{ "--announcement-color": suggestion.swatch } as CSSProperties}
                                        />
                                    )}
                                    {suggestion.user && (
                                        <span
                                            className="multi-chat-panel__command-avatar"
                                            style={
                                                {
                                                    "--platform-color":
                                                        PLATFORM_INFO[suggestion.user.platform as SendPlatform]?.color
                                                } as CSSProperties
                                            }
                                            title={PLATFORM_INFO[suggestion.user.platform as SendPlatform]?.label}
                                        >
                                            {suggestion.user.avatar ? (
                                                <img
                                                    src={suggestion.user.avatar}
                                                    alt=""
                                                />
                                            ) : (
                                                suggestion.user.name.charAt(0).toUpperCase()
                                            )}
                                        </span>
                                    )}
                                    {suggestion.images?.map(image => (
                                        <img
                                            key={image.platform}
                                            className="multi-chat-panel__command-image"
                                            src={image.url}
                                            alt=""
                                            title={PLATFORM_INFO[image.platform as SendPlatform]?.label}
                                        />
                                    ))}
                                    {suggestion.label}
                                    {suggestion.usage && (
                                        <span className="multi-chat-panel__command-usage"> {suggestion.usage}</span>
                                    )}
                                </span>
                                {suggestion.description && (
                                    <span className="multi-chat-panel__command-description">{suggestion.description}</span>
                                )}
                            </button>
                        </li>
                    ))}
                </ul>
            )}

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

            {announcing && (
                <div
                    className="multi-chat-panel__announcement-colors"
                    role="radiogroup"
                    aria-label="Color del anuncio"
                >
                    <Megaphone size={13} />
                    <span>Anuncio</span>
                    {ANNOUNCEMENT_COLORS.map(({ color, label, value }) => (
                        <button
                            key={color}
                            type="button"
                            role="radio"
                            aria-checked={announcementColor === color}
                            aria-label={label}
                            title={label}
                            className={`multi-chat-panel__announcement-color${announcementColor === color ? " multi-chat-panel__announcement-color--active" : ""}`}
                            style={{ "--announcement-color": value } as CSSProperties}
                            onClick={() => {
                                setAnnouncementColor(color);
                                textareaRef.current?.focus();
                            }}
                        />
                    ))}
                    <small>En Kick se envía como mensaje</small>
                </div>
            )}

            <button
                type="button"
                className={`multi-chat-panel__composer-toggle multi-chat-panel__composer-announce${announcing ? " multi-chat-panel__composer-toggle--active" : ""}`}
                style={
                    {
                        "--platform-color": ANNOUNCEMENT_COLORS.find(c => c.color === announcementColor)?.value
                    } as CSSProperties
                }
                aria-pressed={announcing}
                aria-label="Modo anuncio"
                title={announcing ? "Enviar como mensaje normal" : "Enviar como anuncio"}
                disabled={sending}
                onClick={() => {
                    setAnnouncing(current => !current);
                    textareaRef.current?.focus();
                }}
            >
                <Megaphone size={14} />
            </button>

            {onPin && (
                <button
                    type="button"
                    className="multi-chat-panel__composer-toggle multi-chat-panel__composer-pin"
                    aria-label="Fijar mensaje"
                    title="Enviar un mensaje nuevo al chat de Twitch y fijarlo"
                    disabled={sending}
                    onClick={() => {
                        onPin(isCommand(text) ? "" : text.trim());
                        setText("");
                    }}
                >
                    <Pin size={14} />
                </button>
            )}

            <textarea
                ref={textareaRef}
                className="panel-input multi-chat-panel__composer-input"
                rows={1}
                value={text}
                maxLength={SEND_MAX_LENGTH}
                placeholder={placeholder}
                disabled={sending}
                onChange={event => {
                    setText(singleLine(event.target.value));
                    setHighlighted(0);
                    setSuggestionsClosed(false);
                    setHistoryBack(0);
                }}
                onKeyDown={handleKeyDown}
            />

            <button
                type="submit"
                className="multi-chat-panel__composer-send"
                aria-label={announcing ? "Enviar anuncio" : "Enviar mensaje"}
                title={announcing ? "Enviar anuncio (Enter)" : "Enviar mensaje (Enter)"}
                disabled={!canSend}
            >
                <SendHorizontal size={14} />
            </button>
        </form>
    );
}
