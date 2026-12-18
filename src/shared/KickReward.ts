// src/shared/KickReward.ts

/** Una recompensa de puntos de Kick. */
export interface KickReward {
    id: string;
    title: string;
    description: string;
    cost: number;
    /** #rrggbb */
    color: string;
    enabled: boolean;
    paused: boolean;
    /** El espectador escribe un texto al canjearla. */
    userInput: boolean;
    /** Los canjes se completan solos, sin pasar por la cola. */
    skipQueue: boolean;
}

/** GET /api/kick/rewards */
export interface KickRewards {
    needsReconnect?: boolean;
    rewards?: KickReward[];
    /** Su panel en Kick. */
    link: string;
}
