// src/shared/Polls.ts

/** La última encuesta y la última predicción de Twitch, o `needsReconnect` sin los permisos. */
export interface Polls {
    needsReconnect?: boolean;
    poll?: Poll | null;
    prediction?: Prediction | null;
}

export interface Poll {
    id: string;
    title: string;
    /** ACTIVE, COMPLETED, TERMINATED, ARCHIVED, MODERATED o INVALID. */
    status: string;
    startedAt: string | null;
    /** Segundos. */
    duration: number;
    choices: { id: string; title: string; votes: number }[];
}

export interface Prediction {
    id: string;
    title: string;
    /** ACTIVE (apuestas abiertas), LOCKED, RESOLVED o CANCELED. */
    status: string;
    startedAt: string | null;
    /** Segundos con las apuestas abiertas. */
    window: number;
    winnerId: string | null;
    outcomes: { id: string; title: string; users: number; points: number; color: string }[];
}
