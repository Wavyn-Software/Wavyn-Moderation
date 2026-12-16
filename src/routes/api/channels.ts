// src/routes/api/channels.ts

import { actions, HttpError, text } from "@/.server/http";
import * as Kick from "@/.server/kick";
import { addSavedChannel, getProfile, getSavedChannels, removeSavedChannel, setChannel } from "@/.server/profile";
import type { SessionUser } from "@/.server/session";
import { getCredentials } from "@/.server/tokens";
import * as Twitch from "@/.server/twitch";
import * as YouTube from "@/.server/youtube";
import { Platform } from "@/shared/Platform";
import { type Channel, isPlatform } from "@/shared/Profile";

const NOT_FOUND: Record<Platform, string> = {
    [Platform.Twitch]: "No se ha encontrado ese canal de Twitch.",
    [Platform.Kick]: "No se ha encontrado ese canal de Kick.",
    [Platform.YouTube]: "No se ha encontrado ese canal de YouTube. Prueba con su @nombre o su dirección."
};

const CHANNEL_REQUIRED = "El canal es obligatorio.";

function platformOf(value: unknown): Platform {
    if (!isPlatform(value)) throw new HttpError(400, "Esa plataforma no existe.");

    return value;
}

/** Un canal de la lista: los que modera en Twitch o los guardados de Kick y YouTube. */
async function findListed({ id: userId }: SessionUser, platform: Platform, id: string): Promise<Channel | undefined> {
    if (platform !== Platform.Twitch) return (await getSavedChannels(userId, platform)).find(channel => channel.id === id);

    return /^\d{1,15}$/.test(id) ? (await Twitch.getUsers(userId, [id]))[0] : undefined;
}

export const action = actions({
    /** Elige el canal que se modera en una plataforma; sin `id`, el de la propia cuenta. */
    PUT: async ({ user, body }) => {
        const platform = platformOf(body.platform);
        const channel = body.id ? await findListed(user, platform, text(body.id, CHANNEL_REQUIRED)) : null;

        if (channel === undefined) throw new HttpError(404, NOT_FOUND[platform]);

        await setChannel(user.id, platform, channel);

        return getProfile(user);
    },

    /** Busca un canal de Kick o YouTube por su nombre o dirección, lo guarda en la lista y lo elige. */
    POST: async ({ user, body }) => {
        const platform = platformOf(body.platform);
        if (platform === Platform.Twitch)
            throw new HttpError(400, "Los canales de Twitch no se añaden: los da la propia Twitch.");

        const channel = await (platform === Platform.Kick ? Kick : YouTube).findChannel(
            user.id,
            text(body.value, "Escribe el nombre o la dirección del canal.", 300)
        );
        if (!channel) throw new HttpError(404, NOT_FOUND[platform]);

        const { accountId } = await getCredentials(user.id, platform);
        const own = channel.id === accountId;

        if (!own) await addSavedChannel(user.id, platform, channel);
        await setChannel(user.id, platform, own ? null : channel);

        return getProfile(user);
    },

    /** Quita un canal de la lista; si era el elegido, se vuelve al de la propia cuenta. */
    DELETE: async ({ user, body }) => {
        await removeSavedChannel(user.id, platformOf(body.platform), text(body.id, CHANNEL_REQUIRED));

        return getProfile(user);
    }
});
