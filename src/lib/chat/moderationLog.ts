// src/lib/chat/moderationLog.ts

import { formatDuration } from "@/lib/chat/userCard";
import { isModerationLogAction, type ModerationEntry, type ModerationLogAction } from "@/shared/ModerationLog";

/** Qué se ha hecho: lo que va después de «Moderador ha» y, si no se sabe quién ha sido, después de «Usuario ha sido». */
const SANCTIONS: Partial<Record<ModerationLogAction, [active: string, passive: string]>> = {
    ban: ["baneado a", "baneado"],
    timeout: ["silenciado a", "silenciado"],
    unban: ["desbaneado a", "desbaneado"],
    untimeout: ["quitado el timeout a", "readmitido en el chat"],
    warn: ["advertido a", "advertido"],
    mod: ["hecho moderador a", "nombrado moderador"],
    unmod: ["quitado de moderador a", "quitado de moderador"],
    vip: ["hecho VIP a", "nombrado VIP"],
    unvip: ["quitado el VIP a", "quitado de VIP"]
};

const OTHERS: Partial<Record<ModerationLogAction, string>> = {
    clear: "vaciado el chat",
    emoteonly: "activado el modo solo emotes",
    emoteonlyoff: "desactivado el modo solo emotes",
    followersoff: "desactivado el modo solo seguidores",
    slowoff: "desactivado el modo lento",
    subscribers: "activado el modo solo suscriptores",
    subscribersoff: "desactivado el modo solo suscriptores",
    uniquechat: "activado los mensajes únicos",
    uniquechatoff: "desactivado los mensajes únicos",
    shield: "activado el modo escudo",
    shieldoff: "desactivado el modo escudo",
    add_blocked_term: "bloqueado un término",
    remove_blocked_term: "quitado un término bloqueado",
    add_permitted_term: "permitido un término",
    remove_permitted_term: "quitado un término permitido",
    unraid: "cancelado la raid"
};

const forSeconds = (seconds: number | undefined, text: string) => (seconds ? ` ${text} ${formatDuration(seconds)}` : "");

function getPhrase({ action, target = "un usuario", seconds }: ModerationEntry): string {
    switch (action) {
        case "timeout":
            return `silenciado a ${target}${forSeconds(seconds, "durante")}`;
        case "delete":
            return `borrado un mensaje de ${target}`;
        case "automod_allow":
            return `aprobado el mensaje de ${target} retenido por AutoMod`;
        case "automod_deny":
            return `rechazado el mensaje de ${target} retenido por AutoMod`;
        case "approve_unban_request":
            return `aceptado la solicitud de desbaneo de ${target}`;
        case "deny_unban_request":
            return `rechazado la solicitud de desbaneo de ${target}`;
        case "slow":
            return `activado el modo lento${forSeconds(seconds, "de")}`;
        case "followers":
            return `activado el modo solo seguidores${forSeconds(seconds, "desde hace")}`;
        case "raid":
            return `iniciado una raid a ${target}`;
        default:
            return OTHERS[action] ?? `${SANCTIONS[action]?.[0]} ${target}`;
    }
}

/** La acción en una frase. Sin moderador, lo que le ha pasado al usuario. */
export function describeEntry(entry: ModerationEntry): string {
    const { action, moderator, target, seconds, source } = entry;
    const passive = SANCTIONS[action]?.[1];

    if (action === "redemption") {
        const points = entry.cost ? ` (${entry.cost.toLocaleString("es-ES")} puntos)` : "";

        return `${target ?? "Alguien"} ha reclamado ${entry.reward ?? "una recompensa"}${points}`;
    }

    const where = source ? ` en el canal de ${source}` : "";

    if (moderator) return `${moderator} ha ${getPhrase(entry)}${where}`;
    if (passive && target)
        return `${target} ha sido ${passive}${forSeconds(action === "timeout" ? seconds : undefined, "durante")}${where}`;

    return `Se ha ${getPhrase(entry)}${where}`;
}

interface ModerateUser {
    user_id: string;
    user_name: string;
    reason?: string | null;
    expires_at?: string;
    message_id?: string;
    message_body?: string;
    moderator_message?: string;
}

/** Lo que se lee de un aviso `channel.moderate`: los datos de cada acción van en un campo con su nombre. */
export type TwitchModerateEvent = {
    action: string;
    moderator_user_name: string;
    source_broadcaster_user_name?: string | null;
    followers?: { follow_duration_minutes: number } | null;
    slow?: { wait_time_seconds: number } | null;
    automod_terms?: { terms: string[] } | null;
    unban_request?: ModerateUser | null;
} & Record<string, unknown>;

/** Una acción de moderación de Twitch; null si es de un tipo que no se conoce. */
export function parseModerate(event: TwitchModerateEvent, at: number): Omit<ModerationEntry, "id" | "platform"> | null {
    const action = event.action.replace(/^shared_chat_/, "");
    if (!isModerationLogAction(action)) return null;

    const user = (event[event.action] ?? event.unban_request ?? {}) as Partial<ModerateUser>;
    const expiresAt = Date.parse(user.expires_at ?? "");

    return {
        action,
        at,
        moderator: event.moderator_user_name,
        target: user.user_name,
        targetId: user.user_id,
        seconds:
            action === "followers"
                ? (event.followers?.follow_duration_minutes ?? 0) * 60
                : action === "slow"
                  ? event.slow?.wait_time_seconds
                  : expiresAt
                    ? Math.max(1, Math.round((expiresAt - at) / 1000))
                    : undefined,
        detail: user.message_body || user.reason || user.moderator_message || event.automod_terms?.terms.join(", ") || undefined,
        // Los demás moderadores no tienen por qué verlo como suyo: es de otro canal del chat compartido.
        source: action === event.action ? undefined : (event.source_broadcaster_user_name ?? undefined),
        ref: user.message_id
    };
}
