// src/shared/ModerationLog.ts

import { Platform } from "@wavyn/core/shared/Platform";
import type { ModeratedPlatform } from "@/shared/Profile";

/** Las acciones de moderación, por la sección del historial en la que salen. */
export const MODERATION_ACTIONS = {
    sanctions: ["ban", "timeout", "unban", "untimeout", "warn", "approve_unban_request", "deny_unban_request"],
    messages: ["delete", "clear", "automod_allow", "automod_deny"],
    channel: [
        "emoteonly",
        "emoteonlyoff",
        "followers",
        "followersoff",
        "slow",
        "slowoff",
        "subscribers",
        "subscribersoff",
        "uniquechat",
        "uniquechatoff",
        "shield",
        "shieldoff",
        "add_blocked_term",
        "remove_blocked_term",
        "add_permitted_term",
        "remove_permitted_term",
        "mod",
        "unmod",
        "vip",
        "unvip",
        "raid",
        "unraid"
    ],
    /** No son acciones de moderación: van en su panel y no en el historial. */
    rewards: ["redemption"]
} as const;

export type ModerationCategory = keyof typeof MODERATION_ACTIONS;

export type ModerationLogAction = (typeof MODERATION_ACTIONS)[ModerationCategory][number];

export const isModerationCategory = (value: unknown): value is ModerationCategory =>
    typeof value === "string" && Object.hasOwn(MODERATION_ACTIONS, value);

export const isModerationLogAction = (value: unknown): value is ModerationLogAction =>
    Object.values(MODERATION_ACTIONS).some(actions => (actions as readonly unknown[]).includes(value));

export const REDEMPTION_STATUSES = ["pending", "accepted", "rejected"] as const;

export type RedemptionStatus = (typeof REDEMPTION_STATUSES)[number];

/** Una acción de moderación en un canal (quién, qué y a quién) o una recompensa reclamada por `target`. */
export interface ModerationEntry {
    id: string;
    platform: ModeratedPlatform;
    action: ModerationLogAction;
    /** Milisegundos. */
    at: number;
    /** Falta si la plataforma no lo dice. */
    moderator?: string;
    targetId?: string;
    target?: string;
    /** Duración de un timeout o del modo lento, o antigüedad para el modo de seguidores. */
    seconds?: number;
    /** El motivo, el mensaje borrado o los términos. */
    detail?: string;
    /** El canal desde el que se ha hecho, en un chat compartido. */
    source?: string;
    /** El mensaje borrado o la recompensa reclamada, para no confundirlos con otros iguales del mismo usuario. */
    ref?: string;
    /** El nombre de la recompensa; falta si la plataforma no lo dice. */
    reward?: string;
    /** Los puntos que ha costado. */
    cost?: number;
    /** Falta si la plataforma no lo dice. */
    status?: RedemptionStatus;
}

/** La misma acción llega a cada moderador conectado casi a la vez: en este margen es una sola. */
export const SAME_MS = 10_000;

/** Si son la misma recompensa reclamada. El chat de Twitch y sus avisos le dan identificadores distintos. */
export const isSameRedemption = (a: ModerationEntry, b: ModerationEntry) =>
    a.platform === b.platform &&
    a.action === "redemption" &&
    b.action === "redemption" &&
    ((a.ref !== undefined && a.ref === b.ref) ||
        (a.platform === Platform.Twitch &&
            a.detail !== undefined &&
            a.detail === b.detail &&
            a.targetId === b.targetId &&
            Math.abs(a.at - b.at) < SAME_MS));

export interface ModerationLogResponse {
    entries: ModerationEntry[];
    /** Si hay más antiguas. */
    more: boolean;
    /** Los canales cuyo historial no se ha podido leer. */
    errors: string[];
}

/** Lo que admite cada texto al guardarlo. */
export const MAX_LOG_TEXT = 500;

/** Las que se guardan en una petición. */
export const MAX_LOG_ENTRIES = 100;
