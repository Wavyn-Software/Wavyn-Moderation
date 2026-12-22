// src/lib/chat/userCard.ts

const DAY_MS = 86_400_000;

const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;

/** "hoy", "hace 12 días", "hace 5 meses", "hace 2 años y 3 meses". */
export function timeSince(at: number, now = Date.now()): string {
    const days = Math.floor((now - at) / DAY_MS);

    if (days < 1) return "hoy";
    if (days < 30) return `hace ${count(days, "día", "días")}`;

    const from = new Date(at);
    const to = new Date(now);
    const total =
        (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth() - (to.getDate() < from.getDate() ? 1 : 0);
    const months = Math.max(1, total);
    const years = Math.floor(months / 12);
    const rest = months % 12;

    return `hace ${[years > 0 && count(years, "año", "años"), rest > 0 && count(rest, "mes", "meses")].filter(Boolean).join(" y ")}`;
}

const DURATION_UNITS: [seconds: number, one: string, many: string][] = [
    [86_400, "día", "días"],
    [3600, "hora", "horas"],
    [60, "minuto", "minutos"],
    [1, "segundo", "segundos"]
];

/** "10 minutos", "1 día": la duración en su unidad más grande. */
export function formatDuration(seconds: number): string {
    const [size, one, many] = DURATION_UNITS.find(([unit]) => seconds >= unit) ?? DURATION_UNITS[3];

    return count(Math.round(seconds / size), one, many);
}

/** Algo que se le ha hecho a un usuario. */
export interface Sanction {
    id: string;
    action: string;
    /** Milisegundos. */
    at: number;
    moderator?: string;
    seconds?: number;
    detail?: string;
}

const LABELS: Record<string, string> = {
    ban: "Baneado",
    unban: "Desbaneado",
    untimeout: "Timeout quitado",
    warn: "Advertido",
    delete: "Mensaje borrado",
    automod_allow: "Mensaje de AutoMod aprobado",
    automod_deny: "Mensaje de AutoMod rechazado",
    approve_unban_request: "Solicitud de desbaneo aceptada",
    deny_unban_request: "Solicitud de desbaneo rechazada",
    mod: "Nombrado moderador",
    unmod: "Quitado de moderador",
    vip: "Nombrado VIP",
    unvip: "Quitado de VIP"
};

/** "Baneado por Moderador", "Timeout de 10 minutos". */
export function describeSanction({ action, moderator, seconds }: Sanction): string {
    const label = action === "timeout" ? `Timeout${seconds ? ` de ${formatDuration(seconds)}` : ""}` : (LABELS[action] ?? action);

    return moderator ? `${label} por ${moderator}` : label;
}
