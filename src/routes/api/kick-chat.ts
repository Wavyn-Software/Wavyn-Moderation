// src/routes/api/kick-chat.ts

import { actions, numericId } from "@/.server/http";
import { openChat } from "@/.server/kick";

/** Activa (o renueva) el chat de un canal de Kick. La página lo repite antes de que caduque. */
export const action = actions({
    POST: ({ user, body }) => openChat(user.id, numericId(body.channelId, "El canal es obligatorio."))
});
