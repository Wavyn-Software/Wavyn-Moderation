// src/routes/api/stream-info/categories.ts

import { HttpError, route, text } from "@/.server/http";
import * as Kick from "@/.server/kick";
import * as Twitch from "@/.server/twitch";
import { Platform } from "@/shared/Platform";

/** Las categorías de Twitch o de Kick que coinciden con lo escrito. */
export const loader = route(async ({ user, query }) => {
    const platform = query.get("platform");
    const search = text(query.get("q"), "Escribe el nombre de la categoría.", 100);

    if (platform === Platform.Twitch) return { categories: await Twitch.searchCategories(user.id, search) };
    if (platform === Platform.Kick) return { categories: await Kick.searchCategories(user.id, search) };

    throw new HttpError(400, "Solo se puede buscar en Twitch y Kick.");
});
