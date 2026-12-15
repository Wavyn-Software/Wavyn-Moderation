// src/routes/api/youtube/live.ts

import { HttpError, route } from "@/.server/http";
import { getLiveChatId } from "@/.server/youtube";

/** El chat del directo elegido; sin `videoId`, del directo activo de la propia cuenta. Null si no está en directo. */
export const loader = route(async ({ user, query }) => {
    const videoId = query.get("videoId") ?? "";

    if (videoId && !/^[\w-]{11}$/.test(videoId)) throw new HttpError(400, "El directo no es válido.");

    return { liveChatId: await getLiveChatId(user.id, videoId) };
});
