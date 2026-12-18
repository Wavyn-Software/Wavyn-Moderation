// src/routes/api/twitch/polls.ts

import { actions, HttpError, numericId, route, text } from "@/.server/http";
import { getCredentials } from "@/.server/tokens";
import { createPoll, createPrediction, endPoll, getPolls, updatePrediction } from "@/.server/twitch";
import { Platform } from "@/shared/Platform";

const CHANNEL_REQUIRED = "El canal es obligatorio.";

/** Twitch solo deja hacerlas desde otra aplicación al dueño del canal. */
async function ownChannel(userId: string, value: unknown) {
    const channelId = numericId(value, CHANNEL_REQUIRED);

    if ((await getCredentials(userId, Platform.Twitch)).accountId !== channelId) {
        throw new HttpError(403, "Twitch solo deja hacer encuestas y predicciones desde otras aplicaciones al dueño del canal.");
    }

    return channelId;
}

export const loader = route(async ({ user, query }) => getPolls(user.id, await ownChannel(user.id, query.get("channelId"))));

export const action = actions({
    /** Empieza una encuesta (`kind: "poll"`) o una predicción (`kind: "prediction"`). */
    POST: async ({ user, body }) => {
        const channelId = await ownChannel(user.id, body.channelId);

        if (body.kind === "poll") return createPoll(user.id, channelId, body);
        if (body.kind === "prediction") return createPrediction(user.id, channelId, body);

        throw new HttpError(400, "Indica si es una encuesta o una predicción.");
    },

    /** Termina la encuesta o cierra, resuelve o cancela la predicción (`status`). */
    PUT: async ({ user, body }) => {
        const channelId = await ownChannel(user.id, body.channelId);
        const id = text(body.id, "Falta la encuesta o la predicción.", 100);

        if (body.kind === "poll") return endPoll(user.id, channelId, id, body.status);
        if (body.kind === "prediction") return updatePrediction(user.id, channelId, id, body.status, body.winner);

        throw new HttpError(400, "Indica si es una encuesta o una predicción.");
    }
});
