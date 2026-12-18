// src/routes/api/twitch/blocked-terms.ts

import { actions, numericId, route, text } from "@/.server/http";
import { addBlockedTerm, getBlockedTerms, removeBlockedTerm } from "@/.server/twitch";

const CHANNEL_REQUIRED = "El canal es obligatorio.";

export const loader = route(async ({ user, query }) => ({
    terms: await getBlockedTerms(user.id, numericId(query.get("channelId"), CHANNEL_REQUIRED))
}));

export const action = actions({
    POST: ({ user, body }) =>
        addBlockedTerm(user.id, numericId(body.channelId, CHANNEL_REQUIRED), text(body.text, "Escribe el término.")),

    DELETE: ({ user, body }) =>
        removeBlockedTerm(user.id, numericId(body.channelId, CHANNEL_REQUIRED), text(body.id, "Falta el término.", 100))
});
