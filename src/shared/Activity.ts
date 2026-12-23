// src/shared/Activity.ts

import type { ChatEventKind } from "@wavyn/core/shared/ChatMessage";
import type { Platform } from "@wavyn/core/shared/Platform";

export type ActivityKind = ChatEventKind | "follow";

/** Algo que ha pasado en el canal: un aviso del chat o un seguidor nuevo. */
export interface Activity {
    id: string;
    platform: Platform;
    kind: ActivityKind;
    text: string;
    /** Lo que ha escrito el usuario. */
    detail?: string;
    timestamp: number;
}
