// src/lib/chat/connection.ts

import type { Activity } from "@/shared/Activity";
import type { AutoModMessage } from "@wavyn/core/shared/AutoModMessage";
import type { ChatMessage } from "@wavyn/core/shared/ChatMessage";
import type { ChatModes } from "@wavyn/core/shared/ChatModes";
import type { ModerationEntry } from "@/shared/ModerationLog";
import type { TwitchEvents } from "@/shared/TwitchEvents";

/** `offline`: el canal de YouTube no está en directo, así que no hay chat que leer. */
export type ChatState = "connecting" | "online" | "offline" | "error";

export interface ChatStatus {
    state: ChatState;
    /** Qué falla, para mostrarlo. */
    error?: string;
}

/** Lo que avisa el chat de una plataforma. */
export interface ChatHandlers {
    onMessage(message: ChatMessage): void;
    onDelete(messageId: string): void;
    onDeleteUser(userId: string): void;
    onClear(): void;
    onStatus(status: ChatStatus): void;
    /** Lo que no es un mensaje del chat: los seguidores nuevos. */
    onActivity(activity: Omit<Activity, "platform">): void;
    /** Las acciones de moderación que se ven en el chat. */
    onModeration(entry: Omit<ModerationEntry, "platform">): void;
    /** Los modos del chat que han cambiado. */
    onModes(modes: Partial<ChatModes>): void;
}

export interface TwitchEventHandlers {
    onHeld(message: AutoModMessage): void;
    onResolved(messageId: string): void;
    onFollow(activity: Omit<Activity, "platform">): void;
    onModeration(entry: Omit<ModerationEntry, "platform">): void;
    onShield(active: boolean): void;
    /** Qué avisos llegarán o, si no llega ninguno, por qué. */
    onAvailable(events: TwitchEvents | null, error?: string): void;
}

/** Cierra la conexión. */
export type Disconnect = () => void;

const RETRY_MS = 2000;
const MAX_RETRY_MS = 30_000;

interface SocketOptions {
    url: string;
    onOpen?(socket: WebSocket): void;
    onMessage(data: string, socket: WebSocket): void;
    /** Se ha cortado; se volverá a conectar. */
    onClose?(): void;
    /** Si no llega nada en este tiempo, la conexión se da por perdida y se abre otra. */
    silenceMs?: number;
    /** Mensaje que se envía cada `silenceMs / 2` para que el servidor conteste. */
    ping?: string;
}

/**
 * WebSocket que se vuelve a conectar solo, cada vez con más espera. `stable()` reinicia la espera: se llama cuando la
 * conexión ya funciona, no al abrirse (un servidor que cierra nada más abrir no debe reconectar sin parar).
 */
export function openSocket({ url, onOpen, onMessage, onClose, silenceMs, ping }: SocketOptions) {
    let socket: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    let closed = false;
    let lastActivity = Date.now();

    function connect(target: string) {
        const current = new WebSocket(target);

        socket = current;
        lastActivity = Date.now();

        current.addEventListener("open", () => {
            lastActivity = Date.now();
            if (!closed) onOpen?.(current);
        });

        current.addEventListener("message", event => {
            if (closed || socket !== current) return;

            lastActivity = Date.now();
            onMessage(String(event.data), current);
        });

        current.addEventListener("close", () => lost(current));
    }

    function lost(current: WebSocket) {
        if (closed || socket !== current) return;

        socket = null;
        onClose?.();
        timer = setTimeout(() => connect(url), Math.min(RETRY_MS * 2 ** attempts++, MAX_RETRY_MS));
    }

    const watchdog = silenceMs
        ? setInterval(() => {
              if (!socket) return;

              if (Date.now() - lastActivity > silenceMs) {
                  // Sin red, el evento "close" puede tardar minutos: no se espera.
                  const current = socket;
                  current.close();
                  lost(current);
              } else if (ping && socket.readyState === WebSocket.OPEN) {
                  socket.send(ping);
              }
          }, silenceMs / 2)
        : undefined;

    connect(url);

    return {
        stable: () => {
            attempts = 0;
        },
        /** Cambia a la dirección que indica el servidor (session_reconnect de EventSub). */
        moveTo: (target: string) => {
            const previous = socket;
            connect(target);
            previous?.close();
        },
        close: () => {
            closed = true;
            clearTimeout(timer);
            clearInterval(watchdog);
            socket?.close();
        }
    };
}
