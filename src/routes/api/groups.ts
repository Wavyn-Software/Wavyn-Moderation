// src/routes/api/groups.ts

import { addGroup, removeGroup, updateGroup } from "@/.server/groups";
import { actions, HttpError, text } from "@/.server/http";
import { getProfile } from "@/.server/profile";
import * as Twitch from "@/.server/twitch";
import { PLATFORM_LABELS, Platform } from "@/shared/Platform";
import {
    type Channel,
    type ChannelGroup,
    MAX_GROUP_NAME,
    MODERATED_PLATFORMS,
    type ModeratedPlatform,
    OWN_GROUP_ID,
    type Profile
} from "@/shared/Profile";

const MAX_GROUPS = 50;

const GROUP_REQUIRED = "El grupo es obligatorio.";
const NOT_FOUND = "Ese grupo ya no existe.";
const OWN_GROUP_FIXED = "«Mis canales» se crea solo con tus cuentas vinculadas: no se puede cambiar ni eliminar.";

/** Un canal que puede estar en un grupo: el de la propia cuenta, uno que modera o el que ya estaba. */
async function findChannel(profile: Profile, platform: ModeratedPlatform, id: string, current?: Channel): Promise<Channel> {
    const account = profile.accounts.find(({ provider }) => provider === platform);
    if (!account) throw new HttpError(409, `Vincula tu cuenta de ${PLATFORM_LABELS[platform]} desde tu perfil.`);

    if (id === account.id) {
        return { id, login: account.username, name: account.displayName, avatarUrl: account.avatarUrl };
    }
    if (id === current?.id) return current;

    const moderated = platform === Platform.Twitch ? await Twitch.getModeratedChannels(profile.id) : profile.savedChannels;
    const channel = moderated.find(item => item.id === id);
    if (!channel) throw new HttpError(403, `Ese canal de ${PLATFORM_LABELS[platform]} no está entre los que moderas.`);

    return channel;
}

/** `{ name, channels: { twitch: id, kick: id } }`, con los datos de cada canal. */
async function readGroup(profile: Profile, body: Record<string, unknown>, current?: ChannelGroup) {
    const name = text(body.name, "Escribe un nombre para el grupo.", MAX_GROUP_NAME);
    const ids = (body.channels ?? {}) as Partial<Record<ModeratedPlatform, unknown>>;
    const channels: ChannelGroup["channels"] = {};

    for (const platform of MODERATED_PLATFORMS) {
        const id = ids[platform];
        if (id) channels[platform] = await findChannel(profile, platform, String(id), current?.channels[platform]);
    }

    if (Object.keys(channels).length === 0) throw new HttpError(400, "Elige al menos un canal.");

    return { name, channels };
}

export const action = actions({
    POST: async ({ user, body }) => {
        const profile = await getProfile(user);
        if (profile.groups.filter(group => !group.own).length >= MAX_GROUPS)
            throw new HttpError(409, `No puedes tener más de ${MAX_GROUPS} grupos.`);

        await addGroup(user.id, await readGroup(profile, body));

        return getProfile(user);
    },

    PUT: async ({ user, body }) => {
        const id = text(body.id, GROUP_REQUIRED);
        if (id === OWN_GROUP_ID) throw new HttpError(400, OWN_GROUP_FIXED);
        const profile = await getProfile(user);
        const current = profile.groups.find(group => group.id === id);
        if (!current) throw new HttpError(404, NOT_FOUND);

        if (!(await updateGroup(user.id, { id, ...(await readGroup(profile, body, current)) }))) {
            throw new HttpError(404, NOT_FOUND);
        }

        return getProfile(user);
    },

    DELETE: async ({ user, body }) => {
        const id = text(body.id, GROUP_REQUIRED);
        if (id === OWN_GROUP_ID) throw new HttpError(400, OWN_GROUP_FIXED);

        await removeGroup(user.id, id);

        return getProfile(user);
    }
});
