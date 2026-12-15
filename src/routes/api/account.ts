// src/routes/api/account.ts

import { actions, HttpError } from "@/.server/http";
import { getProfile, unlinkAccount } from "@/.server/profile";
import { isProvider } from "@/shared/Profile";

/** Desvincula una cuenta. La última no se puede: no habría forma de volver a entrar. */
export const action = actions<{ provider: string }>({
    DELETE: async ({ user, params: { provider } }) => {
        if (!isProvider(provider)) throw new HttpError(404, "Esa plataforma no existe.");

        if (!(await unlinkAccount(user.id, provider))) {
            throw new HttpError(409, "Es tu única cuenta vinculada: añade otra antes de desvincularla.");
        }

        return getProfile(user);
    }
});
