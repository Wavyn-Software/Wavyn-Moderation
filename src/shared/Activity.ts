// src/shared/Activity.ts

import type { ChatEventKind } from "@/shared/ChatMessage";
import type { Platform } from "@/shared/Platform";

export type ActivityKind = ChatEventKind | "follow" | "timeout" | "ban";

/** Algo que ha pasado en el canal: un aviso del chat, un seguidor nuevo o una sanción. */
export interface Activity {
    id: string;
    platform: Platform;
    kind: ActivityKind;
    text: string;
    /** Lo que ha escrito el usuario o el motivo de la sanción. */
    detail?: string;
    timestamp: number;
}
