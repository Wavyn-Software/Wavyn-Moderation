// src/routes/api/twitch/badges.ts

import { numericId, route } from "@/.server/http";
import { getBadges } from "@/.server/twitch";

export const loader = route(({ user, query }) =>
    getBadges(user.id, numericId(query.get("channelId"), "El canal es obligatorio."))
);
