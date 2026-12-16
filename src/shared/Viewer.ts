// src/shared/Viewer.ts

/** Lo que dice la plataforma de un usuario del chat. Las fechas, en milisegundos. */
export interface ViewerInfo {
    avatarUrl?: string;
    createdAt?: number;
    /** Desde cuándo sigue el canal: null si no lo sigue y, si falta, no se sabe. */
    followedAt?: number | null;
    subscribedMonths?: number;
    /** No se sabe si sigue el canal porque a la cuenta conectada le falta el permiso. */
    needsReconnect?: boolean;
}

/** Un mensaje que ha llegado al chat, aunque ya se haya borrado. */
export interface UserMessage {
    id: string;
    at: number;
    text: string;
    deleted: boolean;
}
