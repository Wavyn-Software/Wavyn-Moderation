// src/.server/db.ts

import { type Db, MongoClient, type ObjectId } from "mongodb";

import { getSecret } from "@/.server/secrets";
import type { Platform } from "@/shared/Platform";
import type { Channel, ChannelGroup, ModeratedPlatform, Provider } from "@/shared/Profile";

/** Base de datos propia, en el mismo servidor que la de la ruleta (`ruleta`), que no se toca. */
const DB_NAME = process.env.WAVYN_DB_NAME || "wavynWeb";

/** Cuenta vinculada: la crea y actualiza Better Auth al iniciar sesión o vincular. Los tokens van cifrados. */
export interface AccountDoc {
    _id: ObjectId;
    userId: ObjectId;
    providerId: Provider;
    accountId: string;
    accessToken?: string | null;
    /** Se borra cuando la plataforma lo rechaza: hay que volver a conectar la cuenta. Google no tiene. */
    refreshToken?: string | null;
    accessTokenExpiresAt?: Date | null;
    /** Alguien está renovando el token: Kick y Twitch invalidan el anterior al usarlo. */
    refreshLockedUntil?: Date | null;
}

/** Nombre e imagen de cada cuenta en su plataforma (Better Auth solo guarda los del perfil). */
export interface IdentityDoc {
    /** `plataforma:id` */
    _id: string;
    username: string;
    displayName: string;
    avatarUrl?: string;
}

/** Canales elegidos por cada perfil (sin elegir, el de la propia cuenta), los que ha añadido a su lista y sus grupos. */
export type ChannelsDoc = { _id: ObjectId; saved?: { [Platform.Kick]?: Channel[] }; groups?: ChannelGroup[] } & Partial<
    Record<ModeratedPlatform, Channel>
>;

// En desarrollo el módulo se recarga con cada cambio: la conexión se conserva.
const store = globalThis as { wavynDb?: Promise<Db> };

async function connect(): Promise<Db> {
    const client = new MongoClient(await getSecret("DB_URI"), {
        serverSelectionTimeoutMS: 5000,
        socketTimeoutMS: 10_000,
        ignoreUndefined: true
    });
    const db = (await client.connect()).db(DB_NAME);

    // Una cuenta es de un solo perfil, y cada perfil tiene como mucho una de cada plataforma. Better Auth no lo impide.
    await db.collection("account").createIndexes([
        { key: { providerId: 1, accountId: 1 }, unique: true },
        { key: { userId: 1, providerId: 1 }, unique: true }
    ]);

    return db;
}

export function getDb(): Promise<Db> {
    store.wavynDb ??= connect().catch((error: unknown) => {
        store.wavynDb = undefined;
        throw error;
    });

    return store.wavynDb;
}

export const getAccounts = async () => (await getDb()).collection<AccountDoc>("account");

export const getIdentities = async () => (await getDb()).collection<IdentityDoc>("identity");

export const getChannels = async () => (await getDb()).collection<ChannelsDoc>("channels");
