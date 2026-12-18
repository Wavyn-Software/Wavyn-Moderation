// src/shared/UnbanRequest.ts

/** Una solicitud de desbaneo pendiente de Twitch. */
export interface UnbanRequest {
    id: string;
    userId: string;
    userLogin: string;
    userName: string;
    /** Lo que ha escrito el usuario. */
    text: string;
    createdAt: string | null;
}

/** Un término bloqueado del chat de Twitch. */
export interface BlockedTerm {
    id: string;
    text: string;
    createdAt: string | null;
    /** null: no caduca. */
    expiresAt: string | null;
}
