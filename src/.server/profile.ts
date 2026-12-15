// src/.server/profile.ts

import { ObjectId } from "mongodb";

import {
    type AccountDoc,
    type ChannelsDoc,
    getAccounts,
    getChannels,
    getDb,
    getIdentities,
    type IdentityDoc
} from "@/.server/db";
import type { Identity } from "@/.server/oauth";
import type { SessionUser } from "@/.server/session";
import { Platform } from "@/shared/Platform";
import {
    type Channel,
    type Channels,
    isPlatform,
    type LinkedAccount,
    type Profile,
    type Provider,
    PROVIDERS,
    type SelectedChannel
} from "@/shared/Profile";

const identityId = (provider: Provider, accountId: string) => `${provider}:${accountId}`;

function toLinkedAccount({ providerId, accountId, refreshToken }: AccountDoc, identities: IdentityDoc[]): LinkedAccount {
    const identity = identities.find(({ _id }) => _id === identityId(providerId, accountId));

    return {
        provider: providerId,
        id: accountId,
        username: identity?.username ?? accountId,
        displayName: identity?.displayName ?? accountId,
        avatarUrl: identity?.avatarUrl,
        needsReconnect: isPlatform(providerId) && !refreshToken
    };
}

/** El canal de una plataforma: el elegido o, si no hay, el de la propia cuenta. Null sin la cuenta vinculada. */
function selectedChannel(chosen: ChannelsDoc | null, accounts: LinkedAccount[], platform: Platform): SelectedChannel | null {
    const account = accounts.find(item => item.provider === platform);
    if (!account) return null;

    const channel = chosen?.[platform];
    if (channel) return { ...channel, own: false };

    return {
        // En YouTube el canal es un directo: sin elegir ninguno, el que tenga activo la cuenta.
        id: platform === Platform.YouTube ? "" : account.id,
        login: account.username,
        name: account.displayName,
        avatarUrl: account.avatarUrl,
        own: true
    };
}

export async function getProfile({ id, name, image }: SessionUser): Promise<Profile> {
    const userId = new ObjectId(id);
    const [accountDocs, channels] = await Promise.all([
        getAccounts().then(accounts => accounts.find({ userId }).toArray()),
        getChannels().then(collection => collection.findOne({ _id: userId }))
    ]);
    const identities = await (
        await getIdentities()
    )
        .find({ _id: { $in: accountDocs.map(({ providerId, accountId }) => identityId(providerId, accountId)) } })
        .toArray();

    const accounts = accountDocs
        .map(account => toLinkedAccount(account, identities))
        .sort((a, b) => PROVIDERS.indexOf(a.provider) - PROVIDERS.indexOf(b.provider));

    return {
        id,
        name,
        avatarUrl: image ?? undefined,
        accounts,
        channels: Object.fromEntries(
            Object.values(Platform).map(platform => [platform, selectedChannel(channels, accounts, platform)])
        ) as Channels
    };
}

/** Elige el canal que se modera; sin canal, el de la propia cuenta. */
export async function setChannel(userId: string, platform: Platform, channel: Channel | null) {
    await (
        await getChannels()
    ).updateOne({ _id: new ObjectId(userId) }, channel ? { $set: { [platform]: channel } } : { $unset: { [platform]: "" } }, {
        upsert: channel !== null
    });
}

export async function saveIdentity(provider: Provider, { id, username, displayName, avatarUrl }: Identity) {
    await (
        await getIdentities()
    ).replaceOne({ _id: identityId(provider, id) }, { username, displayName, avatarUrl }, { upsert: true });
}

/**
 * Prepara la cuenta para vincularla a un perfil. Si era de otro, pasa a este: quien la vincula acaba de demostrar que es
 * suya. False si el perfil ya tiene una cuenta distinta de esa plataforma.
 */
export async function claimAccount(userId: string, providerId: Provider, accountId: string): Promise<boolean> {
    const accounts = await getAccounts();
    const owner = new ObjectId(userId);

    if (await accounts.findOne({ userId: owner, providerId, accountId: { $ne: accountId } })) return false;

    const moved = await accounts.findOneAndUpdate({ providerId, accountId, userId: { $ne: owner } }, { $set: { userId: owner } });

    if (moved) await deleteProfileIfEmpty(moved.userId);

    return true;
}

/** Desvincula una cuenta. False si es la única: no habría forma de volver a entrar. */
export async function unlinkAccount(userId: string, providerId: Provider): Promise<boolean> {
    const accounts = await getAccounts();
    const owner = new ObjectId(userId);

    if (!(await accounts.findOne({ userId: owner, providerId: { $ne: providerId } }))) return false;

    const account = await accounts.findOneAndDelete({ userId: owner, providerId });

    if (account) await (await getIdentities()).deleteOne({ _id: identityId(providerId, account.accountId) });
    if (isPlatform(providerId)) await setChannel(userId, providerId, null);

    return true;
}

/** Borra un perfil que se ha quedado sin cuentas: ya no se puede entrar en él. */
async function deleteProfileIfEmpty(userId: ObjectId) {
    if (await (await getAccounts()).findOne({ userId })) return;

    const db = await getDb();

    await Promise.all([
        db.collection("user").deleteOne({ _id: userId }),
        db.collection("session").deleteMany({ userId }),
        db.collection("channels").deleteOne({ _id: userId })
    ]);
}
