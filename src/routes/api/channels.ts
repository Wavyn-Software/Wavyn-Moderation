// src/routes/api/channels.ts

import { actions, HttpError, text } from "@/.server/http";
import * as Kick from "@/.server/kick";
import { getProfile, setChannel } from "@/.server/profile";
import type { SessionUser } from "@/.server/session";
import { getCredentials } from "@/.server/tokens";
import * as Twitch from "@/.server/twitch";
import * as YouTube from "@/.server/youtube";
import { Platform } from "@/shared/Platform";
import { type Channel, isPlatform } from "@/shared/Profile";

/** Twitch: id del canal. Kick: nombre o dirección del canal. YouTube: dirección del directo. */
async function findChannel(user: SessionUser, platform: Platform, value: string): Promise<Channel | null> {
    switch (platform) {
        case Platform.Twitch: {
            if (!/^\d+$/.test(value)) return null;

            return (await Twitch.getUsers(user.id, [value]))[0] ?? null;
        }

        case Platform.Kick: {
            const slug = value
                .replace(/^(https?:\/\/)?(www\.)?kick\.com\//i, "")
                .replace(/^@/, "")
                .split(/[/?#]/)[0]
                .toLowerCase();

            return /^[\w-]{1,25}$/.test(slug) ? Kick.findChannel(user.id, slug) : null;
        }

        case Platform.YouTube: {
            const videoId = YouTube.parseVideoId(value);
            const video = videoId ? await YouTube.getVideo(user.id, videoId) : null;

            return videoId && video ? { id: videoId, login: videoId, name: `${video.channelTitle} · ${video.title}` } : null;
        }
    }
}

const NOT_FOUND: Record<Platform, string> = {
    [Platform.Twitch]: "No se ha encontrado ese canal de Twitch.",
    [Platform.Kick]: "No se ha encontrado ese canal de Kick.",
    [Platform.YouTube]: "No se ha encontrado ese directo. Pega la dirección del vídeo de YouTube."
};

/** Elige el canal que se modera en una plataforma; sin `value`, el de la propia cuenta. */
export const action = actions({
    PUT: async ({ user, body: { platform, value } }) => {
        if (!isPlatform(platform)) throw new HttpError(400, "Esa plataforma no existe.");

        let channel: Channel | null = null;

        if (value) {
            channel = await findChannel(user, platform, text(value, NOT_FOUND[platform], 300));
            if (!channel) throw new HttpError(404, NOT_FOUND[platform]);

            // El canal propio se guarda como "sin elegir", para que siga a la cuenta.
            const { accountId } = await getCredentials(user.id, platform);
            if (channel.id === accountId) channel = null;
        }

        await setChannel(user.id, platform, channel);

        return getProfile(user);
    }
});
