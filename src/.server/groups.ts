// src/.server/groups.ts

import { randomUUID } from "node:crypto";

import { ObjectId } from "mongodb";

import { getChannels } from "@/.server/db";
import type { ChannelGroup, ModeratedPlatform } from "@/shared/Profile";

export async function addGroup(userId: string, group: Omit<ChannelGroup, "id">) {
    await (
        await getChannels()
    ).updateOne({ _id: new ObjectId(userId) }, { $push: { groups: { id: randomUUID(), ...group } } }, { upsert: true });
}

/** False si el grupo ya no existe. */
export async function updateGroup(userId: string, group: ChannelGroup): Promise<boolean> {
    const result = await (
        await getChannels()
    ).updateOne({ _id: new ObjectId(userId), "groups.id": group.id }, { $set: { "groups.$": group } });

    return result.matchedCount > 0;
}

export async function removeGroup(userId: string, id: string) {
    await (await getChannels()).updateOne({ _id: new ObjectId(userId) }, { $pull: { groups: { id } } });
}

/** Quita de los grupos un canal que ya no se modera o, sin `channelId`, los de toda la plataforma. Los vacíos se borran. */
export async function removeFromGroups(userId: string, platform: ModeratedPlatform, channelId?: string) {
    const collection = await getChannels();
    const _id = new ObjectId(userId);
    const path = `channels.${platform}`;

    const result = await collection.updateOne(
        { _id, [`groups.${path}.id`]: channelId ?? { $exists: true } },
        { $unset: { [`groups.$[group].${path}`]: "" } },
        { arrayFilters: [{ [`group.${path}.id`]: channelId ?? { $exists: true } }] }
    );

    if (result.modifiedCount > 0) await collection.updateOne({ _id }, { $pull: { groups: { channels: {} } } });
}
