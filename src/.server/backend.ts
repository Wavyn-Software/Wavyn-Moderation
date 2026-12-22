// src/.server/backend.ts

export const BACKEND_URL = process.env.WAVYN_BACKEND_URL || "https://bcknd.xtomanuel.dev";

/** Pide al backend que reciba el chat de un canal de Kick. Devuelve el canal de Redis donde lo publica. */
export async function activateKickChat(accessToken: string, broadcasterUserId: number) {
    const response = await fetch(`${BACKEND_URL}/wavyn-moderation/kick/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ broadcasterUserId }),
        cache: "no-store",
        signal: AbortSignal.timeout(15_000)
    });

    if (!response.ok) throw new Error(`El backend no ha activado el chat de Kick (HTTP ${response.status})`);

    return (await response.json()) as { channel: string; expiresAt: number };
}
