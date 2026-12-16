// src/routes/api/youtube/live.ts

import { route } from "@/.server/http";
import { getLiveChatId } from "@/.server/youtube";

/** El chat del directo que tiene activo la cuenta. Null si no está en directo. */
export const loader = route(async ({ user }) => ({ liveChatId: await getLiveChatId(user.id) }));
