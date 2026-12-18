// src/routes/api/stream-info.ts

import { actions, HttpError, numericId, route, text } from "@/.server/http";
import * as Kick from "@/.server/kick";
import { getCredentials } from "@/.server/tokens";
import * as Twitch from "@/.server/twitch";
import { Platform } from "@/shared/Platform";
import type { StreamInfo } from "@/shared/StreamInfo";

const CHANNEL_REQUIRED = "El canal es obligatorio.";

type EditablePlatform = Platform.Twitch | Platform.Kick;

function editablePlatform(value: unknown): EditablePlatform {
    if (value === Platform.Twitch || value === Platform.Kick) return value;

    throw new HttpError(400, "Solo se puede cambiar en Twitch y Kick.");
}

/** El título y la categoría del canal, si la cuenta puede cambiarlos y si no, dónde hacerlo. */
export const loader = route(async ({ user, query }): Promise<StreamInfo> => {
    const platform = editablePlatform(query.get("platform"));
    const channelId = numericId(query.get("channelId"), CHANNEL_REQUIRED);
    const login = text(query.get("login"), CHANNEL_REQUIRED, 50);
    const own = (await getCredentials(user.id, platform)).accountId === channelId;
    const twitch = platform === Platform.Twitch;

    return {
        ...(await (twitch ? Twitch : Kick).getStreamInfo(user.id, channelId)),
        editable: own,
        maxTitle: twitch ? Twitch.MAX_TWITCH_TITLE : Kick.MAX_KICK_TITLE,
        link: twitch ? Twitch.streamManagerUrl(login) : Kick.channelUrl(login)
    };
});

/** Cambia el título o la categoría en el canal propio. */
export const action = actions({
    PUT: async ({ user, body }) => {
        const platform = editablePlatform(body.platform);
        const channelId = numericId(body.channelId, CHANNEL_REQUIRED);
        const title = body.title === undefined ? undefined : text(body.title, "El título no puede estar vacío.", 140);
        const categoryId = body.categoryId === undefined ? undefined : numericId(body.categoryId, "La categoría no es válida.");

        if (title === undefined && categoryId === undefined) throw new HttpError(400, "No hay nada que cambiar.");

        await (platform === Platform.Twitch ? Twitch : Kick).updateStreamInfo(user.id, channelId, { title, categoryId });
    }
});
