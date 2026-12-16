// src/.server/kick.ts

import { activateKickChat } from "@/.server/backend";
import { HttpError } from "@/.server/http";
import { authorizedFetch, getCredentials } from "@/.server/tokens";
import { Platform } from "@/shared/Platform";
import type { Channel } from "@/shared/Profile";

export const KICK_API = "https://api.kick.com/public/v1";

async function request<T = unknown>(userId: string, method: string, path: string, body?: unknown): Promise<T | undefined> {
    const response = await authorizedFetch(userId, Platform.Kick, `${KICK_API}${path}`, { method, body });
    const data = (await response.json().catch(() => null)) as { data?: T; message?: string } | null;

    if (!response.ok) {
        const details = data?.message ?? "";

        if (response.status === 401) {
            throw new HttpError(
                409,
                "A tu cuenta de Kick le faltan permisos. Vuelve a conectarla desde el inicio y acéptalos todos."
            );
        }
        if (response.status === 403) {
            throw new HttpError(403, `Kick ha denegado la acción: comprueba que eres moderador del canal. ${details}`.trim());
        }

        throw new HttpError(
            response.status === 429 ? 429 : 502,
            `Error de Kick (${response.status}): ${details || "sin detalles"}`
        );
    }

    return data?.data;
}

/** Busca un canal por su nombre o su dirección (kick.com/<nombre>). */
export async function findChannel(userId: string, value: string): Promise<Channel | null> {
    const slug = value
        .replace(/^(https?:\/\/)?(www\.)?kick\.com\//i, "")
        .replace(/^@/, "")
        .split(/[/?#]/)[0]
        .toLowerCase();

    if (!/^[\w-]{1,25}$/.test(slug)) return null;

    const channels = await request<{ broadcaster_user_id: number; slug: string }[]>(
        userId,
        "GET",
        `/channels?slug=${encodeURIComponent(slug)}`
    );
    const channel = channels?.[0];
    if (!channel) return null;

    const id = String(channel.broadcaster_user_id);
    // Solo para mostrarlo: sin estos datos, el canal vale igual.
    const users = await request<{ user_id: number; name: string; profile_picture?: string }[]>(
        userId,
        "GET",
        `/users?id=${id}`
    ).catch(() => null);
    const user = users?.find(({ user_id }) => String(user_id) === id);

    return { id, login: channel.slug, name: user?.name ?? channel.slug, avatarUrl: user?.profile_picture || undefined };
}

export async function deleteMessage(userId: string, messageId: string) {
    await request(userId, "DELETE", `/chat/${encodeURIComponent(messageId)}`);
}

/** Sin `duration` (segundos), es un baneo permanente. */
export async function banUser(userId: string, channelId: string, targetId: string, duration?: number, reason?: string) {
    // Kick cuenta en minutos, hasta 7 días.
    const minutes = duration === undefined ? undefined : Math.ceil(duration / 60);

    if (minutes !== undefined && !(minutes >= 1 && minutes <= 10_080)) {
        throw new HttpError(400, "La duración del timeout en Kick debe estar entre 1 minuto y 7 días.");
    }

    await request(userId, "POST", "/moderation/bans", {
        broadcaster_user_id: Number(channelId),
        user_id: Number(targetId),
        duration: minutes,
        reason: reason?.slice(0, 100)
    });
}

export async function sendMessage(userId: string, channelId: string, content: string, replyTo?: string) {
    const result = await request<{ is_sent?: boolean }>(userId, "POST", "/chat", {
        type: "user",
        broadcaster_user_id: Number(channelId),
        content,
        reply_to_message_id: replyTo
    });

    if (result?.is_sent === false) throw new HttpError(422, "Kick no ha enviado el mensaje.");
}

/** Activa el chat del canal en el backend (Kick solo lo entrega por webhook). */
export async function openChat(userId: string, channelId: string) {
    const { accessToken } = await getCredentials(userId, Platform.Kick);

    try {
        return await activateKickChat(accessToken, Number(channelId));
    } catch (error) {
        console.error(`[Kick] No se pudo abrir el chat de ${channelId}:`, error);

        throw new HttpError(502, "No se puede recibir el chat de Kick en este momento. Se volverá a intentar automáticamente.");
    }
}
