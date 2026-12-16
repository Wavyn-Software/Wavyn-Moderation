// src/routes/api/kick-search.ts

import { route } from "@/.server/http";
import { searchChannels } from "@/.server/kick";

/** Canales de Kick que coinciden con lo que se está escribiendo. */
export const loader = route(({ user, query }) => searchChannels(user.id, query.get("q") ?? ""));
