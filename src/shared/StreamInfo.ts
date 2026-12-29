// src/shared/StreamInfo.ts

import type { StreamCategory } from "@wavyn/core/shared/StreamCategory";

export type { StreamCategory };

/** El título y la categoría de un canal de Twitch, Kick o YouTube (GET /api/stream-info). */
export interface StreamInfo {
    title: string;
    category: StreamCategory | null;
    /** null si la plataforma no dice cuáles tiene (Kick). */
    tags: string[] | null;
    /** Solo el dueño del canal puede cambiarlos desde otra aplicación. */
    editable: boolean;
    maxTitle: number;
    /** Solo YouTube: si hay un directo en emisión o programado, cuyo título se cambia. */
    live?: boolean;
    /** Donde cambiarlos en la plataforma. */
    link: string;
}
