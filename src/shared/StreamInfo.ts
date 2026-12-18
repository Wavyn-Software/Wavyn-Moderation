// src/shared/StreamInfo.ts

export interface StreamCategory {
    id: string;
    name: string;
    imageUrl?: string;
}

/** El título y la categoría de un canal de Twitch o de Kick. */
export interface StreamInfo {
    title: string;
    category: StreamCategory | null;
    /** null si la plataforma no dice cuáles tiene (Kick). */
    tags: string[] | null;
    /** Solo el dueño del canal puede cambiarlos desde otra aplicación. */
    editable: boolean;
    maxTitle: number;
    /** Donde cambiarlos en la plataforma. */
    link: string;
}
