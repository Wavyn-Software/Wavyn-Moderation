// src/routes/api/kick/rewards.ts

import { actions, route, text } from "@/.server/http";
import { createReward, deleteReward, getRewards, rewardFields, updateReward } from "@/.server/kick";

/** Las recompensas del canal de Kick de la cuenta (la API no deja las de otros canales). */
export const loader = route(({ user }) => getRewards(user.id));

export const action = actions({
    POST: ({ user, body }) => createReward(user.id, rewardFields(body, true)),

    /** `{ id, ...campos }`: cambia una recompensa (también pausarla o desactivarla). */
    PUT: ({ user, body }) => updateReward(user.id, text(body.id, "Falta la recompensa.", 50), rewardFields(body, false)),

    DELETE: ({ user, body }) => deleteReward(user.id, text(body.id, "Falta la recompensa.", 50))
});
