// src/routes/api/channels.ts

import { actions, HttpError, text } from "@/.server/http";
import * as Kick from "@/.server/kick";
import { addSavedChannel, getProfile, getSavedChannels, removeSavedChannel, setChannel } from "@/.server/profile";
import { getCredentials } from "@/.server/tokens";
import * as Twitch from "@/.server/twitch";
import { PLATFORM_LABELS, Platform } from "@/shared/Platform";
import { type Channel, isModeratedPlatform, type ModeratedPlatform } from "@/shared/Profile";

const CHANNEL_REQUIRED = "El canal es obligatorio.";

/** Un canal de la lista: los que modera en Twitch o los guardados de Kick. */
async function findListed(userId: string, platform: ModeratedPlatform, id: string): Promise<Channel | undefined> {
    if (platform === Platform.Kick) return (await getSavedChannels(userId)).find(channel => channel.id === id);

    return /^\d{1,15}$/.test(id) ? (await Twitch.getUsers(userId, [id]))[0] : undefined;
}

export const action = actions({
    /** Elige el canal que se modera en Twitch o Kick; sin `id`, el de la propia cuenta. */
    PUT: async ({ user, body: { platform, id } }) => {
        if (!isModeratedPlatform(platform)) throw new HttpError(400, "En esa plataforma no se pueden elegir canales.");

        const channel = id ? await findListed(user.id, platform, text(id, CHANNEL_REQUIRED)) : null;
        if (channel === undefined) throw new HttpError(404, `No se ha encontrado ese canal de ${PLATFORM_LABELS[platform]}.`);

        await setChannel(user.id, platform, channel);

        return getProfile(user);
    },

    /** Busca un canal de Kick por su nombre o dirección y, si la cuenta lo modera, lo guarda en la lista. */
    POST: async ({ user, body }) => {
        const channel = await Kick.findChannel(user.id, text(body.value, "Escribe el nombre o la dirección del canal.", 300));
        if (!channel) throw new HttpError(404, "No se ha encontrado ese canal de Kick.");

        const { accountId } = await getCredentials(user.id, Platform.Kick);

        if (channel.id === accountId) throw new HttpError(409, "Tu canal ya está en la lista.");
        if (!(await Kick.isModerator(user.id, channel))) {
            throw new HttpError(403, `No eres moderador de ${channel.name} en Kick.`);
        }

        await addSavedChannel(user.id, channel);

        return getProfile(user);
    },

    /** Quita un canal de Kick de la lista; si era el elegido, se vuelve al de la propia cuenta. */
    DELETE: async ({ user, body }) => {
        await removeSavedChannel(user.id, text(body.id, CHANNEL_REQUIRED));

        return getProfile(user);
    }
});
