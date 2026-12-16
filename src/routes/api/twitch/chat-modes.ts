// src/routes/api/twitch/chat-modes.ts

import { actions, HttpError, numericId, route } from "@/.server/http";
import { getShieldMode, setShieldMode, updateChatModes } from "@/.server/twitch";
import { type ChatModes, MAX_FOLLOWER_MINUTES, SLOW_SECONDS } from "@/shared/ChatModes";

const CHANNEL_REQUIRED = "El canal es obligatorio.";

const SWITCHES = ["subscribers", "emotes", "unique"] as const;

/** Un número entre esos límites, o null para desactivar el modo. */
function readLimit(value: unknown, min: number, max: number, message: string): number | null {
    if (value === null) return null;
    if (typeof value === "number" && Number.isInteger(value) && value >= min && value <= max) return value;

    throw new HttpError(400, message);
}

function readModes(body: Record<string, unknown>): Partial<ChatModes> {
    const modes: Partial<ChatModes> = {};

    if (body.slow !== undefined) {
        const { min, max } = SLOW_SECONDS;
        modes.slow = readLimit(body.slow, min, max, `El modo lento debe estar entre ${min} y ${max} segundos.`);
    }
    if (body.followers !== undefined) {
        modes.followers = readLimit(body.followers, 0, MAX_FOLLOWER_MINUTES, "El tiempo de seguidor no puede pasar de 3 meses.");
    }

    for (const key of SWITCHES) {
        const value = body[key];
        if (value === undefined) continue;
        if (typeof value !== "boolean") throw new HttpError(400, "El modo del chat no es válido.");

        modes[key] = value;
    }

    return modes;
}

/** Los modos del chat llegan por el propio chat; el modo escudo, no. */
export const loader = route(async ({ user, query }) => ({
    shield: await getShieldMode(user.id, numericId(query.get("channelId"), CHANNEL_REQUIRED))
}));

/** Cambia el modo escudo o los modos que se indiquen. */
export const action = actions({
    PUT: async ({ user, body }) => {
        const channelId = numericId(body.channelId, CHANNEL_REQUIRED);

        if (typeof body.shield === "boolean") return setShieldMode(user.id, channelId, body.shield);

        const modes = readModes(body);
        if (Object.keys(modes).length === 0) throw new HttpError(400, "No hay nada que cambiar.");

        await updateChatModes(user.id, channelId, modes);
    }
});
