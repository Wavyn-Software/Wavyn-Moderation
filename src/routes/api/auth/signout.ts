// src/routes/api/auth/signout.ts

import { getAuth } from "@/.server/auth";
import { actions } from "@/.server/http";

export const action = actions({
    POST: async ({ request }) => (await getAuth()).api.signOut({ headers: request.headers, asResponse: true })
});
