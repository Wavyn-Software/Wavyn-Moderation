// src/.server/live.ts

import { HttpError } from "@/.server/http";
import * as Kick from "@/.server/kick";
import { getProfile } from "@/.server/profile";
import type { SessionUser } from "@/.server/session";
import * as Twitch from "@/.server/twitch";
import { channelTargetId, type LiveResponse, type LiveStream, type LiveTarget } from "@/shared/Live";
import { PLATFORM_LABELS, Platform } from "@/shared/Platform";
import { type Channel, type Channels, MODERATED_PLATFORMS, type ModeratedPlatform, type Profile } from "@/shared/Profile";

const getAccount = (profile: Profile, platform: Platform) => profile.accounts.find(({ provider }) => provider === platform);

/** El canal de la propia cuenta. */
function ownChannel(profile: Profile, platform: ModeratedPlatform): Channel | undefined {
    const account = getAccount(profile, platform);

    return account && { id: account.id, login: account.username, name: account.displayName, avatarUrl: account.avatarUrl };
}

/** Los directos del canal propio, los que modera y los de sus grupos. */
async function getStreams(profile: Profile, platform: ModeratedPlatform): Promise<LiveStream[]> {
    const own = ownChannel(profile, platform);
    if (!own) return [];

    const grouped = profile.groups.flatMap(({ channels }) => channels[platform] ?? []);

    if (platform === Platform.Kick) return Kick.getStreams(profile.id, [own, ...profile.savedChannels, ...grouped]);

    const moderated = await Twitch.getModeratedIds(profile.id);

    return Twitch.getStreams(profile.id, [...new Set([own.id, ...moderated, ...grouped.map(({ id }) => id)])]);
}

const viewers = ({ streams }: LiveTarget) => Object.values(streams).reduce((total, stream) => total + (stream?.viewers ?? 0), 0);

/** Los canales que modera la cuenta y están en directo. Los de un grupo van juntos. */
export async function getLiveTargets(user: SessionUser): Promise<LiveResponse> {
    const profile = await getProfile(user);
    const errors: string[] = [];
    const targets = new Map<string, LiveTarget>();

    const results = await Promise.allSettled(MODERATED_PLATFORMS.map(platform => getStreams(profile, platform)));

    for (const [index, result] of results.entries()) {
        const platform = MODERATED_PLATFORMS[index];

        if (result.status === "rejected") {
            console.error(`[Directos] No se pudieron consultar los de ${PLATFORM_LABELS[platform]}:`, result.reason);
            errors.push(
                result.reason instanceof HttpError
                    ? result.reason.message
                    : `No se han podido consultar los directos de ${PLATFORM_LABELS[platform]}.`
            );
            continue;
        }

        for (const stream of result.value) {
            const { id, name, avatarUrl } = stream.channel;
            const group = profile.groups.find(({ channels }) => channels[platform]?.id === id);
            const targetId = group?.id ?? channelTargetId(platform, id);
            const target = targets.get(targetId) ?? {
                id: targetId,
                name: group?.name ?? name,
                avatarUrl,
                own: false,
                streams: {}
            };

            target.own ||= getAccount(profile, platform)?.id === id;
            target.streams[platform] = stream;
            targets.set(targetId, target);
        }
    }

    return { targets: [...targets.values()].sort((a, b) => viewers(b) - viewers(a)), errors };
}

async function findChannel(profile: Profile, platform: ModeratedPlatform, id: string): Promise<Channel | undefined> {
    const own = ownChannel(profile, platform);

    if (!own || own.id === id) return own;
    if (platform === Platform.Kick) return profile.savedChannels.find(channel => channel.id === id);
    if (!(await Twitch.getModeratedIds(profile.id)).includes(id)) return undefined;

    return (await Twitch.getUsers(profile.id, [id]))[0];
}

/** Lo que se modera en `/moderate/:id`: un grupo o un canal. Null si no existe o no se modera. */
export async function getModerationTarget(
    profile: Profile,
    targetId: string
): Promise<{ name: string; channels: Channels } | null> {
    const group = profile.groups.find(({ id }) => id === targetId);
    const found: Partial<Record<ModeratedPlatform, Channel>> = { ...group?.channels };

    if (!group) {
        const [, platform, id] = /^(twitch|kick)-(\d{1,15})$/.exec(targetId) ?? [];
        if (!id) return null;

        found[platform as ModeratedPlatform] = await findChannel(profile, platform as ModeratedPlatform, id);
    }

    const channels: Channels = { [Platform.Twitch]: null, [Platform.Kick]: null, [Platform.YouTube]: null };

    for (const platform of MODERATED_PLATFORMS) {
        const channel = found[platform];
        if (channel) channels[platform] = { ...channel, own: getAccount(profile, platform)?.id === channel.id };
    }

    const name = group?.name ?? channels.twitch?.name ?? channels.kick?.name;

    return name ? { name, channels } : null;
}
