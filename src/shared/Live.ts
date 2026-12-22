// src/shared/Live.ts

import type { Channel, ModeratedPlatform } from "@/shared/Profile";

export interface LiveStream {
    channel: Channel;
    title: string;
    category?: string;
    viewers: number;
    startedAt: string;
    thumbnailUrl?: string;
}

/** Lo que se modera en una página: un canal o un grupo, con las plataformas en las que está en directo. */
export interface LiveTarget {
    /** El del grupo o el de `channelTargetId`. */
    id: string;
    name: string;
    avatarUrl?: string;
    own: boolean;
    streams: Partial<Record<ModeratedPlatform, LiveStream>>;
}

export interface LiveResponse {
    targets: LiveTarget[];
    /** Por qué falta alguna plataforma. */
    errors: string[];
}

export const channelTargetId = (platform: ModeratedPlatform, channelId: string) => `${platform}-${channelId}`;
