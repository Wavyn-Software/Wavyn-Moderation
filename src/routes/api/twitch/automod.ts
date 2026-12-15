// src/routes/api/twitch/automod.ts

import { actions, numericId, text } from "@/.server/http";
import { subscribeAutoMod } from "@/.server/twitch";

/** Suscribe a AutoMod la conexión de EventSub que ha abierto el navegador. */
export const action = actions({
    POST: ({ user, body }) =>
        subscribeAutoMod(
            user.id,
            numericId(body.channelId, "El canal es obligatorio."),
            text(body.sessionId, "La sesión de EventSub es obligatoria.")
        )
});
