// src/routes/api/twitch/users.ts

import { numericId, route } from "@/.server/http";
import { getUsers } from "@/.server/twitch";

/** Datos públicos de un canal (el de origen en un chat compartido). */
export const loader = route(async ({ user, query }) => {
    const [channel] = await getUsers(user.id, [numericId(query.get("id"), "El canal es obligatorio.")]);

    return channel ?? null;
});
