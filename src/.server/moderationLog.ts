// src/.server/moderationLog.ts

import { createHash } from "node:crypto";

import { getModerationLog, type ModerationLogDoc } from "@/.server/db";
import { HttpError } from "@/.server/http";
import * as Kick from "@/.server/kick";
import { getProfile } from "@/.server/profile";
import type { SessionUser } from "@/.server/session";
import * as Twitch from "@/.server/twitch";
import {
    isModerationLogAction,
    MAX_LOG_ENTRIES,
    MAX_LOG_TEXT,
    MODERATION_ACTIONS,
    type ModerationCategory,
    type ModerationEntry,
    type ModerationLogResponse,
    REDEMPTION_STATUSES,
    SAME_MS
} from "@/shared/ModerationLog";
import { PLATFORM_LABELS, Platform } from "@/shared/Platform";
import type { ModeratedPlatform } from "@/shared/Profile";

const PAGE_SIZE = 50;

/** Cuánto vale haber comprobado que se modera un canal. */
const ACCESS_MS = 5 * 60_000;
const MAX_ACCESS = 5000;

/** Se guarda lo que acaba de pasar, con algo de margen por la hora de cada equipo. */
const MAX_AGE_MS = 10 * 60_000;
/** Las recompensas llevan la hora a la que se reclamaron, aunque se acepten o se rechacen días después. */
const MAX_REDEMPTION_AGE_MS = 90 * 86_400_000;

export interface LogChannel {
    platform: ModeratedPlatform;
    id: string;
}

const toKey = ({ platform, id }: LogChannel) => `${platform}:${id}`;

const access = new Map<string, number>();

/** Si la cuenta modera el canal ahora: el historial es de sus moderadores, no de quien lo fue. */
async function moderates(user: SessionUser, { platform, id }: LogChannel): Promise<boolean> {
    const { accounts, savedChannels, groups } = await getProfile(user);
    const account = accounts.find(({ provider }) => provider === platform);

    if (!account) return false;
    if (account.id === id) return true;
    if (platform === Platform.Twitch) return (await Twitch.getModeratedIds(user.id)).includes(id);

    const channel = [...savedChannels, ...groups.flatMap(({ channels }) => channels.kick ?? [])].find(item => item.id === id);

    return channel !== undefined && Kick.isModerator(user.id, channel);
}

async function checkAccess(user: SessionUser, channel: LogChannel) {
    const key = `${user.id}:${toKey(channel)}`;

    if ((access.get(key) ?? 0) > Date.now()) return;
    if (!(await moderates(user, channel))) {
        throw new HttpError(403, `No eres moderador de ese canal de ${PLATFORM_LABELS[channel.platform]}.`);
    }

    if (access.size >= MAX_ACCESS) access.clear();
    access.set(key, Date.now() + ACCESS_MS);
}

const readText = (value: unknown, maxLength = MAX_LOG_TEXT) =>
    (typeof value === "string" && value.trim().slice(0, maxLength)) || undefined;

/** Una acción que envía la página; null si no vale. */
function readEntry(value: unknown, platform: ModeratedPlatform): Omit<ModerationEntry, "id"> | null {
    const fields = (value ?? {}) as Record<string, unknown>;
    const { action, at, moderator, target, targetId, seconds, detail, source, ref, reward, cost, status } = fields;

    if (!isModerationLogAction(action) || typeof at !== "number") return null;

    const age = Date.now() - at;
    if (!(age >= -MAX_AGE_MS && age <= (action === "redemption" ? MAX_REDEMPTION_AGE_MS : MAX_AGE_MS))) return null;

    return {
        platform,
        action,
        at,
        moderator: readText(moderator, 60),
        target: readText(target, 60),
        targetId: typeof targetId === "string" && /^\d{1,15}$/.test(targetId) ? targetId : undefined,
        seconds: typeof seconds === "number" && seconds >= 0 && seconds < 1e9 ? Math.round(seconds) : undefined,
        detail: readText(detail),
        source: readText(source, 60),
        ref: readText(ref, 60),
        ...(action === "redemption" && {
            reward: readText(reward, 100),
            cost: typeof cost === "number" && cost >= 0 && cost < 1e12 ? Math.round(cost) : undefined,
            status: REDEMPTION_STATUSES.find(item => item === status)
        })
    };
}

/** El identificador de una acción: el mismo la envíe quien la envíe. `offset`, el margen anterior o el siguiente. */
function toId(channel: string, entry: Omit<ModerationEntry, "id">, offset = 0) {
    const { platform, at, action, moderator, targetId, target, detail, source } = entry;
    // Twitch identifica de una forma en el chat y de otra en los avisos las recompensas con texto: se reconocen por él.
    const ref = action === "redemption" && platform === Platform.Twitch && detail ? undefined : entry.ref;
    const content = [channel, action, moderator, targetId ?? target, detail, source, ref, Math.floor(at / SAME_MS) + offset];

    return createHash("sha256").update(JSON.stringify(content)).digest("base64url");
}

/** Guarda lo que la página ha visto pasar en el canal. Lo ven todos sus moderadores. */
export async function addEntries(user: SessionUser, channel: LogChannel, values: unknown) {
    if (!Array.isArray(values) || values.length > MAX_LOG_ENTRIES) throw new HttpError(400, "El historial enviado no es válido.");

    await checkAccess(user, channel);

    const key = toKey(channel);
    const entries = values.flatMap(value => readEntry(value, channel.platform) ?? []);
    if (entries.length === 0) return;

    const collection = await getModerationLog();

    // Otro moderador la ha podido guardar justo antes o después de cambiar el margen.
    const near = entries.flatMap(entry => [toId(key, entry, -1), toId(key, entry, 1)]);
    const saved = await collection.find({ _id: { $in: near } }).toArray();
    const getSavedId = (entry: Omit<ModerationEntry, "id">) =>
        [-1, 1]
            .map(offset => toId(key, entry, offset))
            .find(id => saved.some(({ _id, at }) => _id === id && Math.abs(at.getTime() - entry.at) < SAME_MS));

    const operations = entries.flatMap(entry => {
        const savedId = getSavedId(entry);
        if (savedId && entry.action !== "redemption") return [];

        const { at, reward, cost, status, ...rest } = entry;
        // De una recompensa se puede saber más después: su nombre, y si se ha aceptado o rechazado. «Pendiente» solo vale
        // al guardarla: ese aviso puede llegar tarde.
        const pending = status === "pending";
        const details = { ...(reward && { reward }), ...(cost !== undefined && { cost }), ...(status && !pending && { status }) };

        return {
            updateOne: {
                filter: { _id: savedId ?? toId(key, entry) },
                update: {
                    $setOnInsert: { ...rest, ...(pending && { status }), channel: key, at: new Date(at) },
                    ...(Object.keys(details).length > 0 && { $set: details })
                },
                upsert: true
            }
        };
    });

    // En orden: una recompensa se reclama antes de aceptarse.
    if (operations.length > 0) await collection.bulkWrite(operations);
}

interface LogFilter {
    /** Milisegundos: solo lo anterior. */
    before: number;
    category?: ModerationCategory;
    targetId?: string;
}

/** Lo último que se ha guardado de esos canales, de lo más reciente a lo más antiguo. */
export async function getEntries(
    user: SessionUser,
    channels: LogChannel[],
    { before, category, targetId }: LogFilter
): Promise<ModerationLogResponse> {
    const results = await Promise.allSettled(channels.map(channel => checkAccess(user, channel)));
    const errors: string[] = [];

    const allowed = channels.filter((_, index) => {
        const result = results[index];
        if (result.status === "fulfilled") return true;
        if (!(result.reason instanceof HttpError)) throw result.reason;

        errors.push(result.reason.message);

        return false;
    });

    if (allowed.length === 0) return { entries: [], more: false, errors };

    const docs = await (
        await getModerationLog()
    )
        .find({
            channel: { $in: allowed.map(toKey) },
            at: { $lt: new Date(before) },
            action: category ? { $in: [...MODERATION_ACTIONS[category]] } : { $nin: [...MODERATION_ACTIONS.rewards] },
            ...(targetId && { targetId })
        })
        .sort({ at: -1 })
        .limit(PAGE_SIZE + 1)
        .toArray();

    return { entries: docs.slice(0, PAGE_SIZE).map(toEntry), more: docs.length > PAGE_SIZE, errors };
}

const toEntry = ({ _id, channel: _channel, at, ...entry }: ModerationLogDoc): ModerationEntry => ({
    id: _id,
    at: at.getTime(),
    ...entry
});
