// src/shared/ChatMessage.ts

import type { Platform } from "@wavyn/core/shared/Platform";

export type ChatEventKind =
    | "subscription"
    | "resubscription"
    | "gift"
    | "community-gift"
    | "raid"
    | "bits"
    | "kicks"
    | "redemption"
    | "announcement"
    | "other";

/**
 * Aviso del chat del directo (suscripciones, regalos, bits, KICKs, canjes...), como lo muestra la propia plataforma.
 * Solo lo muestra el Multi Chat.
 */
export interface ChatEvent {
    kind: ChatEventKind;

    /** Texto del aviso ("Pepe se ha suscrito con nivel 1. ¡Lleva 5 meses!"). */
    text: string;

    /** Cifra destacada (bits, KICKs, puntos, suscripciones regaladas, espectadores...). */
    amount?: number;
}

export interface ChatMessage {
    id: string;

    platform: Platform;

    user: {
        id: string;
        username: string;
        displayName: string;
        color?: string;
        profileImageUrl?: string;
    };

    timestamp: number;

    badges?: {
        id: string;
        imageUrl?: string;
    }[];

    isSubscriber?: boolean;
    isModerator?: boolean;
    isBroadcaster?: boolean;

    isEmoteType?: boolean;

    /**
     * Canal de origen del mensaje durante un chat compartido de Twitch (Stream Together), también en las demás plataformas.
     * No existe fuera de un chat compartido.
     */
    source?: {
        id: string;
        login: string;
        displayName: string;
        profileImageUrl?: string;
    };

    /**
     * Aviso de la plataforma, no un mensaje escrito por el usuario (suscripción, regalo, canje...). Los overlays de chat
     * no lo muestran; el Multi Chat sí (event).
     */
    system?: boolean;

    /** Aviso del chat: en los avisos (system) y en los mensajes con bits. */
    event?: ChatEvent;

    /** Chat en directo de YouTube al que pertenece (necesario para responder). */
    liveChatId?: string;

    fragments?: {
        type: "text" | "emote" | "mention" | "link";
        id?: string;
        text: string;
        imageUrl?: string;
        url?: string;
    }[];
}
