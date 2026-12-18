// src/routes/api/twitch/unban-requests.ts

import { actions, HttpError, numericId, route, text } from "@/.server/http";
import { getUnbanRequests, resolveUnbanRequest } from "@/.server/twitch";

const CHANNEL_REQUIRED = "El canal es obligatorio.";

export const loader = route(async ({ user, query }) => ({
    requests: await getUnbanRequests(user.id, numericId(query.get("channelId"), CHANNEL_REQUIRED))
}));

export const action = actions({
    /** `{ id, approve, resolution? }`: acepta o rechaza una solicitud. */
    PUT: ({ user, body }) => {
        if (typeof body.approve !== "boolean") throw new HttpError(400, "Indica si se acepta o se rechaza.");

        return resolveUnbanRequest(
            user.id,
            numericId(body.channelId, CHANNEL_REQUIRED),
            text(body.id, "Falta la solicitud de desbaneo.", 100),
            body.approve,
            typeof body.resolution === "string" ? body.resolution.slice(0, 500) : undefined
        );
    }
});
