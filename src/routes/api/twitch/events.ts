// src/routes/api/twitch/events.ts

import { actions, numericId, text } from "@/.server/http";
import { subscribeEvents } from "@/.server/twitch";

/** Suscribe a los avisos del canal la conexión de EventSub que ha abierto el navegador. */
export const action = actions({
    POST: ({ user, body }) =>
        subscribeEvents(
            user.id,
            numericId(body.channelId, "El canal es obligatorio."),
            text(body.sessionId, "La sesión de EventSub es obligatoria.")
        )
});
