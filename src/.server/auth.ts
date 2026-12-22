// src/.server/auth.ts

import { randomUUID } from "node:crypto";

import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { genericOAuth } from "better-auth/plugins/generic-oauth";

import { getDb } from "@/.server/db";
import { fetchIdentity, type Identity, OAUTH } from "@/.server/oauth";
import { claimAccount, saveIdentity } from "@/.server/profile";
import { isProvider, PROVIDERS } from "@/shared/Profile";

/** Google solo identifica: sus tokens no se usan, así que no se guardan. */
const withoutGoogleTokens = (account: { providerId?: string }) =>
    Promise.resolve(
        account.providerId === "google"
            ? {
                  data: {
                      accessToken: null,
                      refreshToken: null,
                      idToken: null,
                      accessTokenExpiresAt: null,
                      refreshTokenExpiresAt: null
                  }
              }
            : undefined
    );

function getProviders() {
    return PROVIDERS.flatMap(provider => {
        const { clientId, clientSecret, authorizationUrl, tokenUrl, scopes, options } = OAUTH[provider];

        if (!clientId || !clientSecret) {
            console.warn(`[OAuth] ${provider} no está configurado: no se puede iniciar sesión con esa plataforma`);
            return [];
        }

        return {
            providerId: provider as string,
            clientId,
            clientSecret,
            authorizationUrl,
            tokenUrl,
            scopes,
            ...options,
            getUserInfo: async (tokens: { accessToken?: string; scopes?: string[] }) => {
                const identity = await fetchIdentity(provider, tokens.accessToken, tokens.scopes);

                return (
                    identity && {
                        ...identity,
                        name: identity.displayName,
                        image: identity.avatarUrl,
                        // Better Auth exige un correo distinto en cada perfil. El real no se pide: no hace falta, y no debe
                        // servir para juntar cuentas.
                        email: `${randomUUID()}@wavyn.invalid`,
                        emailVerified: false
                    }
                );
            }
        };
    });
}

async function createAuth() {
    return betterAuth({
        appName: "Wavyn - Moderation",
        baseURL: process.env.BETTER_AUTH_URL || "http://localhost:5190",
        secret: process.env.BETTER_AUTH_SECRET,
        database: mongodbAdapter(await getDb()),
        // Adonde se vuelve si el inicio de sesión no se reconoce (caducado o de otro navegador).
        onAPIError: { errorURL: "/" },
        advanced: {
            cookiePrefix: "wavyn",
            // 10 minutos para entrar en la plataforma, lo mismo que dura el intento en la base de datos (por defecto, 5).
            cookies: { state: { attributes: { maxAge: 60 * 10 } } }
        },
        // 30 días, que se alargan con el uso.
        session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
        account: {
            encryptOAuthTokens: true,
            // Las cuentas solo se vinculan con la sesión iniciada, nunca porque coincida el correo.
            accountLinking: { disableImplicitLinking: true, allowDifferentEmails: true, trustedProviders: [...PROVIDERS] }
        },
        user: {
            /** Antes de crear el perfil, vincular la cuenta o entrar con ella. */
            async validateUserInfo({ user, source }) {
                const provider = source.oauth?.providerId;
                const identity = source.oauth?.profile as Identity | undefined;

                if (!isProvider(provider) || !identity) return { error: "unexpected" };
                if (identity.error) return { error: identity.error };

                if (source.action === "link-account" && !(await claimAccount(String(user.id), provider, identity.id))) {
                    return { error: "already_linked" };
                }

                await saveIdentity(provider, identity);
            }
        },
        databaseHooks: {
            account: { create: { before: withoutGoogleTokens }, update: { before: withoutGoogleTokens } }
        },
        plugins: [genericOAuth({ config: getProviders() })]
    });
}

let auth: ReturnType<typeof createAuth> | null = null;

/** La dirección de la base de datos puede venir de Infisical, así que se crea en la primera petición. */
export function getAuth() {
    auth ??= createAuth().catch((error: unknown) => {
        auth = null;
        throw error;
    });

    return auth;
}

const getKey = async () => (await (await getAuth()).$context).secretConfig;

/** Con el mismo cifrado que usa Better Auth al guardar los tokens. */
export const encryptToken = async (value: string) => symmetricEncrypt({ key: await getKey(), data: value });

export const decryptToken = async (value: string) => symmetricDecrypt({ key: await getKey(), data: value });
