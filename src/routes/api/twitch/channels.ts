// src/routes/api/twitch/channels.ts

import { route } from "@/.server/http";
import { getModeratedChannels } from "@/.server/twitch";

/** Canales que modera la cuenta de Twitch vinculada. */
export const loader = route(({ user }) => getModeratedChannels(user.id));
