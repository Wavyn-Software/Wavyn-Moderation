// src/lib/chat/slashCommands.ts

import { CHAT_COMMANDS, type ChatCommandInfo as ChatCommand } from "@/shared/ChatCommands";

/** Qué se escribe en un parámetro: texto libre, un usuario, una categoría, el color de un anuncio o una opción. */
export type ParamKind = "text" | "user" | "category" | "color" | "choice";

/** Un parámetro de un comando: un recuadro con su nombre dentro del campo, como los comandos de Discord. */
export interface CommandParam {
    name: string;
    kind: ParamKind;
    optional?: boolean;
    /** Se queda con el resto del texto (puede tener espacios): es el último. */
    rest?: boolean;
    /** Lo que se sugiere (en las opciones también se puede escribir otra cosa). */
    options?: readonly string[];
    /** Lo que significa cada opción, junto a ella en la lista (p. ej. los segundos en minutos u horas). */
    labels?: Readonly<Record<string, string>>;
}

/** Las duraciones del timeout, en segundos (las mismas que los botones de moderación). */
const TIMEOUT_SECONDS = ["1", "30", "60", "600", "1800", "3600", "14400", "43200", "86400", "604800", "1209600"];
const TIMEOUT_LABELS: Readonly<Record<string, string>> = {
    "1": "1 s",
    "30": "30 s",
    "60": "1 min",
    "600": "10 min",
    "1800": "30 min",
    "3600": "1 h",
    "14400": "4 h",
    "43200": "12 h",
    "86400": "1 día",
    "604800": "7 días",
    "1209600": "14 días"
};

const user = (name = "usuario"): CommandParam => ({ name, kind: "user" });
const onOff: CommandParam = { name: "estado", kind: "choice", options: ["on", "off"] };

/** Los parámetros de cada comando, por su nombre (no por sus alias). */
const COMMAND_PARAMS: Record<string, readonly CommandParam[]> = {
    title: [{ name: "título", kind: "text", rest: true }],
    category: [{ name: "categoría", kind: "category", rest: true }],
    emotemode: [onOff],
    subscribers: [onOff],
    uniquechat: [onOff],
    shield: [onOff],
    slow: [{ name: "segundos", kind: "choice", optional: true, options: ["10", "30", "60", "120", "off"] }],
    followers: [{ name: "tiempo", kind: "choice", optional: true, options: ["10m", "1h", "1d", "1w", "off"] }],
    pin: [
        { name: "duración", kind: "choice", optional: true, options: ["30s", "1m", "5m", "10m", "30m"] },
        { name: "mensaje", kind: "text", rest: true }
    ],
    announcement: [
        { name: "color", kind: "color", optional: true },
        { name: "mensaje", kind: "text", rest: true }
    ],
    marker: [{ name: "nota", kind: "text", optional: true, rest: true }],
    shoutout: [user("canal")],
    raid: [user("canal")],
    commercial: [{ name: "segundos", kind: "choice", optional: true, options: ["30", "60", "90", "120", "150", "180"] }],
    warn: [user(), { name: "motivo", kind: "text", rest: true }],
    vip: [user()],
    unvip: [user()],
    mod: [user()],
    unmod: [user()],
    timeout: [
        user(),
        { name: "segundos", kind: "choice", optional: true, options: TIMEOUT_SECONDS, labels: TIMEOUT_LABELS },
        { name: "motivo", kind: "text", optional: true, rest: true }
    ],
    ban: [user(), { name: "motivo", kind: "text", optional: true, rest: true }],
    unban: [user()]
};

/**
 * Los que Twitch (y en Kick, el título y la categoría) solo dejan hacer desde otra aplicación al dueño del canal: en uno
 * que se modera, abren su página.
 */
export const OWNER_ONLY: ReadonlySet<string> = new Set([
    "title",
    "category",
    "marker",
    "commercial",
    "raid",
    "unraid",
    "vip",
    "unvip",
    "mod",
    "unmod"
]);

/** El comando con ese nombre o alias (sin la barra). */
export function findCommand(name: string): ChatCommand | undefined {
    const typed = name.toLowerCase();

    return CHAT_COMMANDS.find(command => command.name === typed || command.aliases?.includes(typed));
}

export function commandParams(command: ChatCommand): readonly CommandParam[] {
    return COMMAND_PARAMS[command.name] ?? [];
}

/** El comando escrito hasta el espacio tras su nombre ("/ban "): pasa a escribirse en bloques. */
export function typedCommand(text: string): ChatCommand | undefined {
    const match = /^\/(\S+)\s$/.exec(text);

    return match ? findCommand(match[1]) : undefined;
}

/** El primer parámetro obligatorio sin rellenar, o -1. */
export function missingParam(params: readonly CommandParam[], values: readonly string[]): number {
    return params.findIndex((param, index) => !param.optional && !values[index]?.trim());
}

/** El comando como texto (/ban pepe spam), con lo escrito en cada parámetro. */
export function buildCommand(command: ChatCommand, values: readonly string[]): string {
    const params = commandParams(command);
    const parts = params
        .map((param, index) => {
            const value = values[index]?.trim() ?? "";
            return param.kind === "user" ? value.replace(/^@/, "") : value;
        })
        .filter(Boolean);

    return [`/${command.name}`, ...parts].join(" ");
}
