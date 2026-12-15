// src/routes/api/youtube/chat.ts

import { route, text } from "@/.server/http";
import { getMessages } from "@/.server/youtube";

/** Mensajes nuevos del chat en directo desde `pageToken`. */
export const loader = route(({ user, query }) =>
    getMessages(user.id, text(query.get("liveChatId"), "El chat es obligatorio."), query.get("pageToken"))
);
