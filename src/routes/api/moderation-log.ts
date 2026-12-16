// src/routes/api/moderation-log.ts

import { actions, HttpError, numericId, route } from "@/.server/http";
import { addEntries, getEntries, type LogChannel } from "@/.server/moderationLog";
import { isModerationCategory } from "@/shared/ModerationLog";
import { isModeratedPlatform } from "@/shared/Profile";

const CHANNEL_REQUIRED = "El canal es obligatorio.";

function readChannel(platform: unknown, id: unknown): LogChannel {
    if (!isModeratedPlatform(platform)) throw new HttpError(400, CHANNEL_REQUIRED);

    return { platform, id: numericId(id, CHANNEL_REQUIRED) };
}

/** `?channel=twitch:1&channel=kick:2`, con `before`, `category` y `targetId` opcionales. */
export const loader = route(({ user, query }) => {
    const channels = query.getAll("channel").map(value => {
        const [platform, id] = value.split(":");

        return readChannel(platform, id);
    });
    if (channels.length === 0 || channels.length > 2) throw new HttpError(400, CHANNEL_REQUIRED);

    const before = Number(query.get("before") ?? Date.now());
    if (!Number.isFinite(before) || Math.abs(before) > 8.64e15) throw new HttpError(400, "La fecha no es válida.");

    const category = query.get("category");
    const targetId = query.get("targetId");

    return getEntries(user, channels, {
        before,
        category: isModerationCategory(category) ? category : undefined,
        targetId: targetId ? numericId(targetId, "El usuario no es válido.") : undefined
    });
});

export const action = actions({
    POST: ({ user, body }) => addEntries(user, readChannel(body.platform, body.channelId), body.entries)
});
