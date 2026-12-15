// src/routes/api/twitch/pin.ts

import { actions, numericId, route, text } from "@/.server/http";
import { getPinned, pinDuration, pinMessage, sendMessage, unpinMessage } from "@/.server/twitch";

const CHANNEL_REQUIRED = "El canal es obligatorio.";
const ID_REQUIRED = "El identificador del mensaje es obligatorio.";

export const loader = route(async ({ user, query }) => ({
    pinned: await getPinned(user.id, numericId(query.get("channelId"), CHANNEL_REQUIRED))
}));

export const action = actions({
    /** Fija un mensaje del chat o, sin `messageId`, envía uno nuevo (`text`) y lo fija. */
    PUT: async ({ user, body }) => {
        const channelId = numericId(body.channelId, CHANNEL_REQUIRED);
        // Antes de enviar nada: con una duración que no vale, el mensaje saldría en el chat sin fijarse.
        const duration = pinDuration(body.duration);
        const messageId = body.messageId
            ? text(body.messageId, ID_REQUIRED)
            : await sendMessage(user.id, channelId, text(body.text, "El mensaje no puede estar vacío."));

        await pinMessage(user.id, channelId, messageId, duration);
    },

    DELETE: ({ user, body }) =>
        unpinMessage(user.id, numericId(body.channelId, CHANNEL_REQUIRED), text(body.messageId, ID_REQUIRED))
});
