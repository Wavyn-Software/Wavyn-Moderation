// src/routes/api/live.ts

import { route } from "@/.server/http";
import { getLiveTargets } from "@/.server/live";

/** Los canales que modera la cuenta y están en directo. */
export const loader = route(({ user }) => getLiveTargets(user));
