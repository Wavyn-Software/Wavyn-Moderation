// src/.server/oauth.ts

import type { GenericOAuthConfig } from "better-auth/plugins/generic-oauth";

import { PLATFORM_LABELS, type Platform } from "@/shared/Platform";
import type { Provider } from "@/shared/Profile";
import type { AuthErrorCode } from "@/shared/authErrors";
import { BACKEND_URL } from "@/.server/backend";

/** Quién es la cuenta con la que se ha iniciado sesión, o por qué no vale. */
export interface Identity {
    id: string;
    username: string;
    displayName: string;
    avatarUrl?: string;
    error?: AuthErrorCode;
}

interface ProviderConfig {
    clientId?: string;
    clientSecret?: string;
    authorizationUrl: string;
    tokenUrl: string;
    scopes: string[];
    options?: Partial<GenericOAuthConfig>;
    getIdentity: (get: <T>(url: string) => Promise<T>) => Promise<Identity | null | undefined>;
}

const { TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET, KICK_CLIENT_ID, KICK_CLIENT_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } =
    process.env;

// La misma aplicación de Google para las dos: Google solo identifica y YouTube pide además acceso al canal.
const GOOGLE = {
    clientId: GOOGLE_CLIENT_ID,
    clientSecret: GOOGLE_CLIENT_SECRET,
    authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token"
};

/** Better Auth necesita un id para llegar a `validateUserInfo` (.server/auth.ts), que es donde se rechaza con su motivo. */
const rejected = (error: AuthErrorCode): Identity => ({ id: error, username: "", displayName: "", error });

export const OAUTH: Record<Provider, ProviderConfig> = {
    google: {
        ...GOOGLE,
        scopes: ["openid", "profile"],
        options: { prompt: "select_account" },
        async getIdentity(get) {
            const user = await get<{ sub: string; name?: string; picture?: string }>(
                "https://openidconnect.googleapis.com/v1/userinfo"
            );
            const name = user.name ?? "Usuario de Google";

            return { id: user.sub, username: name, displayName: name, avatarUrl: user.picture };
        }
    },

    twitch: {
        clientId: TWITCH_CLIENT_ID,
        clientSecret: TWITCH_CLIENT_SECRET,
        authorizationUrl: "https://id.twitch.tv/oauth2/authorize",
        tokenUrl: "https://id.twitch.tv/oauth2/token",
        // user:read:moderated_channels: los canales que modera la cuenta, para elegir cuál moderar.
        // moderator:read:followers: los seguidores nuevos, para la actividad del canal.
        // Los avisos de todas las acciones de moderación, para el historial, piden además poder ver los términos bloqueados,
        // las solicitudes de desbaneo, los moderadores y los VIP.
        // channel:read:redemptions: las recompensas reclamadas en el canal de la cuenta.
        // moderator:manage:announcements: los anuncios del chat; channel:manage:broadcast: el título, la categoría y los
        // marcadores del canal propio. El resto, para los comandos y paneles del Multi Chat (shoutouts, raids, VIP,
        // moderadores, encuestas, predicciones, clips, solicitudes de desbaneo y términos bloqueados).
        scopes: [
            "moderator:manage:chat_messages",
            "moderator:manage:banned_users",
            "moderator:manage:warnings",
            "moderator:manage:automod",
            "moderator:manage:chat_settings",
            "moderator:manage:shield_mode",
            "moderator:read:blocked_terms",
            "moderator:read:unban_requests",
            "moderator:read:moderators",
            "moderator:read:vips",
            "moderator:read:followers",
            "channel:read:redemptions",
            "user:read:moderated_channels",
            "user:read:chat",
            "user:write:chat",
            "moderator:manage:announcements",
            "channel:manage:broadcast",
            "moderator:manage:shoutouts",
            "moderator:manage:unban_requests",
            "moderator:manage:blocked_terms",
            "channel:edit:commercial",
            "channel:manage:raids",
            "channel:manage:vips",
            "channel:manage:moderators",
            "channel:manage:polls",
            "channel:manage:predictions",
            "clips:edit"
        ],
        // Twitch no admite PKCE.
        options: { pkce: false },
        async getIdentity(get) {
            const { data } = await get<{
                data: { id: string; login: string; display_name: string; profile_image_url?: string }[];
            }>("https://api.twitch.tv/helix/users");
            const user = data[0];

            return (
                user && {
                    id: user.id,
                    username: user.login,
                    displayName: user.display_name,
                    avatarUrl: user.profile_image_url || undefined
                }
            );
        }
    },

    kick: {
        clientId: KICK_CLIENT_ID,
        clientSecret: KICK_CLIENT_SECRET,
        authorizationUrl: "https://id.kick.com/oauth/authorize",
        tokenUrl: "https://id.kick.com/oauth/token",
        // channel:write: el título y la categoría del canal propio; channel:rewards: sus recompensas de puntos.
        scopes: [
            "user:read",
            "channel:read",
            "channel:write",
            "channel:rewards:read",
            "channel:rewards:write",
            "moderation:ban",
            "moderation:chat_message:manage",
            "chat:write"
        ],
        async getIdentity(get) {
            const [users, channels] = await Promise.all([
                get<{ data: { user_id: number; name: string; profile_picture?: string }[] }>(
                    "https://api.kick.com/public/v1/users"
                ),
                get<{ data: { slug?: string }[] }>("https://api.kick.com/public/v1/channels")
            ]);
            const user = users.data[0];

            return (
                user && {
                    id: String(user.user_id),
                    username: channels.data[0]?.slug || user.name,
                    displayName: user.name,
                    avatarUrl: user.profile_picture || undefined
                }
            );
        }
    },

    youtube: {
        ...GOOGLE,
        scopes: ["https://www.googleapis.com/auth/youtube.force-ssl"],
        // Google solo da el refresh token si se vuelve a pedir el permiso.
        options: { accessType: "offline", prompt: "select_account consent" },
        async getIdentity(get) {
            const { items } = await get<{
                items?: {
                    id: string;
                    snippet: { title: string; customUrl?: string; thumbnails?: { default?: { url?: string } } };
                }[];
            }>("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true");
            const channel = items?.[0];

            if (!channel) return rejected("no_channel");

            return {
                id: channel.id,
                username: channel.snippet.customUrl ?? channel.snippet.title,
                displayName: channel.snippet.title,
                avatarUrl: channel.snippet.thumbnails?.default?.url
            };
        }
    }
};

/**
 * La cuenta que ha dado estos tokens, o null si la plataforma falla.
 *
 * `scopes`: los permisos concedidos (en algunas pantallas se pueden desmarcar). Sin la lista no se puede comprobar: si
 * falta alguno, lo dirá la plataforma al usarlo.
 */
export async function fetchIdentity(provider: Provider, accessToken = "", scopes: string[] = []): Promise<Identity | null> {
    const { clientId = "", scopes: required, getIdentity } = OAUTH[provider];

    // Google devuelve los suyos con otro nombre.
    if (provider !== "google" && scopes.length > 0 && required.some(scope => !scopes.includes(scope)))
        return rejected("permissions");

    try {
        const identity = await getIdentity(async <T>(url: string) => {
            const response = await fetch(url, {
                headers: { Authorization: `Bearer ${accessToken}`, "Client-Id": clientId },
                cache: "no-store",
                signal: AbortSignal.timeout(15_000)
            });

            if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);

            return (await response.json()) as T;
        });

        return identity ?? null;
    } catch (error) {
        console.error(`[OAuth] No se pudo leer la cuenta de ${provider}:`, error);

        return null;
    }
}

/** La plataforma ha rechazado el refresh token: hay que volver a conectar la cuenta. */
export class InvalidRefreshTokenError extends Error {}

/**
 * Renueva los tokens de una cuenta con el backend (POST /<plataforma>-oauth/refresh), el mismo que usa Wavyn - APP:
 * la renovación de las tres plataformas está en un solo sitio (server-backend, src/integrations/oauth/refreshTokens.ts).
 */
export async function refreshTokens(platform: Platform, refreshToken: string) {
    const response = await fetch(`${BACKEND_URL}/${platform}-oauth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
        cache: "no-store",
        signal: AbortSignal.timeout(20_000)
    });

    // 401: la plataforma ha rechazado el refresh token. Lo demás (el backend o la plataforma caídos) se reintenta.
    if (response.status === 401) throw new InvalidRefreshTokenError();

    if (!response.ok) {
        const details = (await response.text()).slice(0, 300);

        throw new Error(`${PLATFORM_LABELS[platform]} no ha renovado el token (HTTP ${response.status}): ${details}`);
    }

    const data = (await response.json()) as { accessToken: string; refreshToken?: string; expiresAt: number };

    return {
        accessToken: data.accessToken,
        refreshToken: data.refreshToken ?? refreshToken,
        expiresAt: new Date(data.expiresAt)
    };
}
