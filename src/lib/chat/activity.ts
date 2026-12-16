// src/lib/chat/activity.ts

import type { Activity } from "@/shared/Activity";

const UNITS: [seconds: number, one: string, many: string][] = [
    [86_400, "día", "días"],
    [3600, "hora", "horas"],
    [60, "minuto", "minutos"],
    [1, "segundo", "segundos"]
];

/** "10 minutos", "1 día": la duración en su unidad más grande. */
export function formatDuration(seconds: number): string {
    const [size, one, many] = UNITS.find(([unit]) => seconds >= unit) ?? UNITS[3];
    const count = Math.round(seconds / size);

    return `${count} ${count === 1 ? one : many}`;
}

/** El aviso de una sanción; con 0 segundos, un baneo permanente. Twitch no dice quién la ha puesto. */
export function describeSanction(name: string, seconds: number, moderator?: string): Pick<Activity, "kind" | "text"> {
    const by = moderator ? ` por ${moderator}` : "";

    return seconds > 0
        ? { kind: "timeout", text: `${name} ha sido silenciado${by} durante ${formatDuration(seconds)}` }
        : { kind: "ban", text: `${name} ha sido baneado${by}` };
}
