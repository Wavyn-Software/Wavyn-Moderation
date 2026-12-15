// src/.server/secrets.ts

import { InfisicalSDK } from "@infisical/sdk";

const CACHE_TTL_MS = 30 * 60_000;

/**
 * Lo que la web lee de Infisical. El proyecto es el de la ruleta: solo se miran estas claves, para no confundir su
 * configuración con la de esta web.
 */
type SecretKey = "DB_URI";

let cache: { values: Map<string, string>; loadedAt: number } | null = null;
let loading: Promise<Map<string, string>> | null = null;

async function load(): Promise<Map<string, string>> {
    const { INFISICAL_URL, INFISICAL_CLIENT_ID, INFISICAL_CLIENT_SECRET, INFISICAL_PROJECT_ID, INFISICAL_ENVIRONMENT } =
        process.env;

    if (!INFISICAL_URL || !INFISICAL_CLIENT_ID || !INFISICAL_CLIENT_SECRET || !INFISICAL_PROJECT_ID || !INFISICAL_ENVIRONMENT) {
        return new Map();
    }

    const client = new InfisicalSDK({ siteUrl: INFISICAL_URL });

    await client.auth().universalAuth.login({ clientId: INFISICAL_CLIENT_ID, clientSecret: INFISICAL_CLIENT_SECRET });

    const { secrets } = await client.secrets().listSecrets({
        environment: INFISICAL_ENVIRONMENT,
        projectId: INFISICAL_PROJECT_ID,
        recursive: true
    });

    return new Map(secrets.map(secret => [secret.secretKey, secret.secretValue]));
}

/** Un secreto: de las variables de entorno o, si no está, de Infisical. */
export async function getSecret(key: SecretKey): Promise<string> {
    const fromEnv = process.env[key];
    if (fromEnv) return fromEnv;

    if (!cache || Date.now() - cache.loadedAt > CACHE_TTL_MS) {
        loading ??= load().finally(() => {
            loading = null;
        });

        try {
            cache = { values: await loading, loadedAt: Date.now() };
        } catch (error) {
            // Con Infisical caído se sigue con los últimos valores conocidos.
            console.error("[Secretos] No se pudo leer Infisical:", error instanceof Error ? error.message : error);
            if (!cache) throw new Error("No se pudo leer la configuración del servidor", { cause: error });
        }
    }

    const value = cache.values.get(key);
    if (!value) throw new Error(`Falta ${key} en la configuración del servidor`);

    return value;
}
