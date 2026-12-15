// src/routes/api/me.ts

import { route } from "@/.server/http";
import { getProfile } from "@/.server/profile";

export const loader = route(({ user }) => getProfile(user));
