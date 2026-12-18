// src/routes/api/stream-info.ts

import { actions, HttpError, numericId, route, text } from "@/.server/http";
import * as Kick from "@/.server/kick";
import { getCredentials } from "@/.server/tokens";
import * as Twitch from "@/.server/twitch";
import * as YouTube from "@/.server/youtube";
import { Platform } from "@/shared/Platform";
import type { StreamInfo } from "@/shared/StreamInfo";

const CHANNEL_REQUIRED = "El canal es obligatorio.";

/** Las etiquetas: como mucho 10, de 25 caracteres, sin repetir; en Twitch, solo letras y números. */
function readTags(value: unknown, platform: EditablePlatform): string[] | undefined {
    if (value === undefined) return undefined;
    if (!Array.isArray(value)) throw new HttpError(400, "Las etiquetas no son válidas.");

    const tags: string[] = [];

    for (const item of value) {
        const tag = typeof item === "string" ? item.trim().replace(/^#/, "") : "";
        if (!tag || tags.some(existing => existing.toLowerCase() === tag.toLowerCase())) continue;
        if (tag.length > 25) throw new HttpError(400, `La etiqueta «${tag}» pasa de 25 caracteres.`);
        if (platform === Platform.Twitch && !/^[\p{L}\p{N}]+$/u.test(tag)) {
            throw new HttpError(400, `Las etiquetas de Twitch solo pueden tener letras y números: «${tag}».`);
        }
        tags.push(tag);
    }

    if (tags.length > 10) throw new HttpError(400, "Como mucho 10 etiquetas.");

    return tags;
}

type EditablePlatform = Platform.Twitch | Platform.Kick;

function editablePlatform(value: unknown): EditablePlatform {
    if (value === Platform.Twitch || value === Platform.Kick) return value;

    throw new HttpError(400, "Solo se puede cambiar en Twitch y Kick.");
}

/** El título y la categoría del canal, si la cuenta puede cambiarlos y si no, dónde hacerlo. */
export const loader = route(async ({ user, query }): Promise<StreamInfo> => {
    // YouTube: siempre el canal de la propia cuenta; solo el título del directo.
    if (query.get("platform") === Platform.YouTube) {
        const { title, live } = await YouTube.getStreamInfo(user.id);

        return {
            title,
            category: null,
            tags: null,
            editable: live,
            live,
            maxTitle: YouTube.MAX_YOUTUBE_TITLE,
            link: YouTube.STUDIO_URL
        };
    }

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
        if (body.platform === Platform.YouTube) {
            return YouTube.updateTitle(user.id, text(body.title, "El título no puede estar vacío.", 140));
        }

        const platform = editablePlatform(body.platform);
        const channelId = numericId(body.channelId, CHANNEL_REQUIRED);
        const title = body.title === undefined ? undefined : text(body.title, "El título no puede estar vacío.", 140);
        const categoryId = body.categoryId === undefined ? undefined : numericId(body.categoryId, "La categoría no es válida.");

        const tags = readTags(body.tags, platform);

        if (title === undefined && categoryId === undefined && tags === undefined) {
            throw new HttpError(400, "No hay nada que cambiar.");
        }

        await (platform === Platform.Twitch ? Twitch : Kick).updateStreamInfo(user.id, channelId, { title, categoryId, tags });
    }
});
