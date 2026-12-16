// src/routes/api/viewer.ts

import { HttpError, numericId, route, text } from "@/.server/http";
import * as Kick from "@/.server/kick";
import * as Twitch from "@/.server/twitch";
import { Platform } from "@/shared/Platform";
import { isModeratedPlatform } from "@/shared/Profile";

const USER_REQUIRED = "El usuario es obligatorio.";
const CHANNEL_REQUIRED = "El canal es obligatorio.";

/** Los datos de un usuario del chat: cuándo creó la cuenta y desde cuándo sigue el canal. */
export const loader = route(({ user, query }) => {
    const platform = query.get("platform");
    if (!isModeratedPlatform(platform)) throw new HttpError(400, "Esa plataforma no da datos de sus usuarios.");

    if (platform === Platform.Kick) {
        return Kick.getViewer(text(query.get("channel"), CHANNEL_REQUIRED, 60), text(query.get("username"), USER_REQUIRED, 60));
    }

    return Twitch.getViewer(
        user.id,
        numericId(query.get("channelId"), CHANNEL_REQUIRED),
        numericId(query.get("userId"), USER_REQUIRED)
    );
});
