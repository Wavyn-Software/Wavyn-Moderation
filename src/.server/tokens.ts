// src/.server/tokens.ts

import { ObjectId } from "mongodb";

import { decryptToken, encryptToken } from "@/.server/auth";
import { getAccounts } from "@/.server/db";
import { HttpError } from "@/.server/http";
import { InvalidRefreshTokenError, OAUTH, refreshTokens } from "@/.server/oauth";
import { PLATFORM_LABELS, type Platform } from "@/shared/Platform";

const REFRESH_BEFORE_MS = 60_000;
const LOCK_MS = 20_000;
const WAIT_MS = 400;
const MAX_WAITS = 30;

export interface Credentials {
    accessToken: string;
    clientId: string;
    /** Id de la cuenta en la plataforma. */
    accountId: string;
}

const reconnectError = (platform: Platform) =>
    new HttpError(409, `La conexión con ${PLATFORM_LABELS[platform]} ha caducado. Vuelve a conectar la cuenta desde tu perfil.`);

/**
 * Token válido de la cuenta vinculada, renovado si hace falta. `staleToken`: la plataforma acaba de rechazar ese token,
 * así que se renueva aunque no haya caducado. Solo lo renueva una petición a la vez, entre todas las instancias.
 */
export async function getCredentials(userId: string, platform: Platform, staleToken?: string): Promise<Credentials> {
    const accounts = await getAccounts();

    for (let attempt = 0; attempt < MAX_WAITS; attempt++) {
        const account = await accounts.findOne({ userId: new ObjectId(userId), providerId: platform });

        if (!account) {
            throw new HttpError(409, `Vincula tu cuenta de ${PLATFORM_LABELS[platform]} desde tu perfil.`);
        }
        if (!account.accessToken || !account.refreshToken) throw reconnectError(platform);

        const accessToken = await decryptToken(account.accessToken);
        const credentials = { accessToken, clientId: OAUTH[platform].clientId ?? "", accountId: account.accountId };

        if (accessToken !== staleToken && (account.accessTokenExpiresAt?.getTime() ?? 0) > Date.now() + REFRESH_BEFORE_MS)
            return credentials;

        // El refresh token en el filtro: si otra petición lo acaba de cambiar (o se ha reconectado la cuenta), no vale.
        const current = { _id: account._id, refreshToken: account.refreshToken };
        const lock = await accounts.updateOne(
            { ...current, $or: [{ refreshLockedUntil: null }, { refreshLockedUntil: { $lt: new Date() } }] },
            { $set: { refreshLockedUntil: new Date(Date.now() + LOCK_MS) } }
        );

        if (lock.modifiedCount === 0) {
            await new Promise(resolve => setTimeout(resolve, WAIT_MS));
            continue;
        }

        try {
            const tokens = await refreshTokens(platform, await decryptToken(account.refreshToken));

            await accounts.updateOne(current, {
                $set: {
                    accessToken: await encryptToken(tokens.accessToken),
                    refreshToken: await encryptToken(tokens.refreshToken),
                    accessTokenExpiresAt: tokens.expiresAt,
                    refreshLockedUntil: null
                }
            });

            return { ...credentials, accessToken: tokens.accessToken };
        } catch (error) {
            const invalid = error instanceof InvalidRefreshTokenError;

            await accounts.updateOne(current, { $set: { refreshLockedUntil: null, ...(invalid ? { refreshToken: null } : {}) } });

            if (invalid) throw reconnectError(platform);

            console.error(`[Cuentas] No se pudo renovar ${platform}:`, error);

            throw new HttpError(
                502,
                `No se pudo renovar la conexión con ${PLATFORM_LABELS[platform]}. Inténtalo de nuevo en unos segundos.`
            );
        }
    }

    throw new HttpError(503, `La conexión con ${PLATFORM_LABELS[platform]} está tardando demasiado. Inténtalo de nuevo.`);
}

/**
 * Hace una petición a la plataforma con la cuenta vinculada. Si rechaza el token (401), lo renueva y la repite una vez.
 */
export async function authorizedFetch(
    userId: string,
    platform: Platform,
    url: string,
    { method = "GET", body }: { method?: string; body?: unknown } = {}
): Promise<Response> {
    const send = ({ accessToken, clientId }: Credentials) =>
        fetch(url, {
            method,
            headers: {
                Authorization: `Bearer ${accessToken}`,
                // Solo lo usan Twitch (obligatorio) y Kick.
                "Client-Id": clientId,
                ...(body === undefined ? {} : { "Content-Type": "application/json" })
            },
            body: body === undefined ? undefined : JSON.stringify(body),
            cache: "no-store",
            signal: AbortSignal.timeout(15_000)
        });

    const credentials = await getCredentials(userId, platform);
    const response = await send(credentials);

    return response.status === 401 ? send(await getCredentials(userId, platform, credentials.accessToken)) : response;
}
