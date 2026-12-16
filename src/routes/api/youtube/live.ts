// src/routes/api/youtube/live.ts

import { HttpError, route } from "@/.server/http";
import { getLiveChatId } from "@/.server/youtube";

/** El chat del directo activo de un canal (o de un directo suelto); sin `id`, de la propia cuenta. Null si no lo hay. */
export const loader = route(async ({ user, query }) => {
    const id = query.get("id") ?? "";

    if (id && !/^([\w-]{11}|UC[\w-]{22})$/.test(id)) throw new HttpError(400, "El canal no es válido.");

    return { liveChatId: await getLiveChatId(user.id, id) };
});
