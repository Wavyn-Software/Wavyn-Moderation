// src/shared/ChatCommands.ts

import type { ChatModes } from "@wavyn/core/shared/ChatModes";

/** Colores de los anuncios de Twitch; `primary` es el del canal. */
export const ANNOUNCEMENT_COLORS = ["primary", "blue", "green", "orange", "purple"] as const;

export type AnnouncementColor = (typeof ANNOUNCEMENT_COLORS)[number];

/** Un comando del campo del chat ya leído. */
export type ChatCommand =
    | { kind: "title"; text: string }
    | { kind: "category"; text: string }
    | { kind: "modes"; modes: Partial<ChatModes> }
    | { kind: "shield"; active: boolean }
    | { kind: "clear" }
    | { kind: "announcement"; color: AnnouncementColor; text: string }
    /** Sin `seconds`, fijado hasta que acabe el directo. */
    | { kind: "pin"; seconds?: number; text: string }
    | { kind: "ban"; user: string; reason?: string }
    | { kind: "timeout"; user: string; seconds: number; reason?: string }
    | { kind: "unban"; user: string }
    | { kind: "warn"; user: string; reason: string }
    | { kind: "shoutout"; channel: string }
    | { kind: "marker"; note?: string }
    /** Segundos de la pausa publicitaria. */
    | { kind: "commercial"; length: number }
    | { kind: "raid"; channel: string }
    | { kind: "unraid" }
    | { kind: "vip"; user: string; on: boolean }
    | { kind: "mod"; user: string; on: boolean }
    | { kind: "clip" };

export interface ChatCommandInfo {
    /** Nombre sin la barra. */
    name: string;
    /** Lo que va detrás del nombre. */
    usage?: string;
    description: string;
    /** Otros nombres que también funcionan. */
    aliases?: string[];
}

/** Los comandos, para sugerirlos al escribir "/". */
export const CHAT_COMMANDS: readonly ChatCommandInfo[] = [
    { name: "title", usage: "<título>", description: "Cambia el título del directo", aliases: ["titulo"] },
    {
        name: "category",
        usage: "<categoría>",
        description: "Cambia la categoría del directo",
        aliases: ["game", "categoria"]
    },
    { name: "emotemode", usage: "on | off", description: "Chat solo con emotes (Twitch)", aliases: ["emoteonly"] },
    { name: "slow", usage: "[segundos] | off", description: "Modo lento, 30 s si no se indica (Twitch)" },
    { name: "followers", usage: "[10m, 1h, 1d...] | off", description: "Solo seguidores (Twitch)" },
    { name: "subscribers", usage: "on | off", description: "Solo suscriptores (Twitch)", aliases: ["subs"] },
    { name: "uniquechat", usage: "on | off", description: "Mensajes únicos (Twitch)" },
    { name: "shield", usage: "on | off", description: "Modo escudo (Twitch)" },
    { name: "clear", description: "Vacía el chat (Twitch)" },
    {
        name: "announcement",
        usage: "[blue | green | orange | purple] <mensaje>",
        description: "Anuncio destacado (Twitch; en Kick, como mensaje)",
        aliases: ["announce", "anuncio"]
    },
    {
        name: "pin",
        usage: "[30s…30m] <mensaje>",
        description: "Envía y fija un mensaje; sin duración, hasta el final del directo (Twitch)",
        aliases: ["fijar"]
    },
    { name: "clip", description: "Crea un clip de los últimos segundos (Twitch)" },
    { name: "marker", usage: "[nota]", description: "Marca este momento del directo (Twitch)" },
    { name: "shoutout", usage: "<canal>", description: "Recomienda otro canal (Twitch)", aliases: ["so"] },
    { name: "raid", usage: "<canal>", description: "Prepara una raid a otro canal (Twitch)" },
    { name: "unraid", description: "Cancela la raid (Twitch)" },
    {
        name: "commercial",
        usage: "[30 | 60 | 90 | 120 | 150 | 180]",
        description: "Pausa publicitaria (en Kick, de 7 a 90 s)",
        aliases: ["ad"]
    },
    { name: "warn", usage: "<usuario> <motivo>", description: "Advierte a un usuario (Twitch)" },
    { name: "vip", usage: "<usuario>", description: "Hace VIP a un usuario (Twitch)" },
    { name: "unvip", usage: "<usuario>", description: "Quita el VIP (Twitch)" },
    { name: "mod", usage: "<usuario>", description: "Hace moderador a un usuario (Twitch)" },
    { name: "unmod", usage: "<usuario>", description: "Quita el moderador (Twitch)" },
    {
        name: "timeout",
        usage: "<usuario> [duración] [motivo]",
        description: "Expulsa temporalmente, 10 min si no se indica"
    },
    { name: "ban", usage: "<usuario> [motivo]", description: "Banea a un usuario" },
    { name: "unban", usage: "<usuario>", description: "Quita el baneo o el timeout", aliases: ["untimeout"] }
];

const DEFAULT_SLOW = 30;
const DEFAULT_TIMEOUT = 600;

const UNITS: Record<string, number> = { s: 1, m: 60, min: 60, h: 3600, d: 86_400, w: 604_800, mo: 2_592_000 };

/** "30" (en la unidad indicada), "30s", "10m", "2h", "1d", "1w", "3mo": en segundos. */
export function parseDuration(text: string, unit: number): number | null {
    const match = /^(\d+)([a-z]*)$/i.exec(text.trim());
    if (!match) return null;

    const multiplier = match[2] ? UNITS[match[2].toLowerCase()] : unit;

    return multiplier ? Number(match[1]) * multiplier : null;
}

/** Duración con su unidad (30s, 5m): un número solo no lo es. */
const durationWithUnit = (word: string) => (/[a-z]$/i.test(word) ? parseDuration(word, 1) : null);

/** El color de un anuncio por su nombre (también en español). */
export function announcementColor(word: string): AnnouncementColor | null {
    switch (word.toLowerCase()) {
        case "primary":
        case "principal":
        case "default":
            return "primary";
        case "blue":
        case "azul":
            return "blue";
        case "green":
        case "verde":
            return "green";
        case "orange":
        case "naranja":
            return "orange";
        case "purple":
        case "morado":
        case "púrpura":
        case "purpura":
            return "purple";
        default:
            return null;
    }
}

/** El texto es un comando ("//texto" se envía como mensaje "/texto"). */
export function isCommand(text: string) {
    return text.startsWith("/") && !text.startsWith("//");
}

/** Comandos que empiezan por lo escrito, mientras aún no hay espacio tras el nombre. */
export function suggestCommands(text: string): ChatCommandInfo[] {
    if (!isCommand(text) || /\s/.test(text)) return [];

    const typed = text.slice(1).toLowerCase();

    return CHAT_COMMANDS.filter(
        command => command.name.startsWith(typed) || command.aliases?.some(alias => alias.startsWith(typed))
    );
}

class UsageError extends Error {}

/** on / off de los comandos como "/emotemode off" (sin nada, on). */
function readSwitch(argument: string): boolean {
    switch (argument.toLowerCase()) {
        case "":
        case "on":
        case "si":
        case "sí":
        case "1":
        case "true":
            return true;
        case "off":
        case "no":
        case "0":
        case "false":
            return false;
        default:
            throw new UsageError(`«${argument}» no es on ni off.`);
    }
}

/** Separa la primera palabra del resto. */
function firstWord(text: string): [string, string] {
    const match = /^(\S+)\s*([\s\S]*)$/.exec(text.trim());

    return match ? [match[1], match[2].trim()] : ["", ""];
}

function userAndRest(rest: string, usage: string): [string, string | undefined] {
    const [user, more] = firstWord(rest);
    const name = user.replace(/^@/, "");

    if (!name) throw new UsageError(`Uso: ${usage}`);

    return [name, more || undefined];
}

/** Lee un comando (el texto empieza por /). Los nombres de Twitch y formas on/off (/emotemode off). */
export function parseCommand(input: string): ChatCommand | { error: string } {
    try {
        return readCommand(input);
    } catch (error) {
        if (error instanceof UsageError) return { error: error.message };
        throw error;
    }
}

function readCommand(input: string): ChatCommand {
    const [rawName, rest] = firstWord(input.trim().replace(/^\/+/, ""));
    const name = rawName.toLowerCase();
    const argument = rest.toLowerCase();

    switch (name) {
        case "title":
        case "titulo":
        case "título":
            if (!rest) throw new UsageError("Uso: /title <título del directo>");
            return { kind: "title", text: rest };

        case "category":
        case "categoria":
        case "categoría":
        case "game":
        case "juego":
            if (!rest) throw new UsageError("Uso: /category <nombre de la categoría>");
            return { kind: "category", text: rest };

        case "slow":
        case "slowmode": {
            if (["off", "no", "0"].includes(argument)) return { kind: "modes", modes: { slow: null } };
            if (!argument || argument === "on") return { kind: "modes", modes: { slow: DEFAULT_SLOW } };

            const seconds = parseDuration(argument, 1);
            if (seconds === null) throw new UsageError("Uso: /slow [segundos] o /slow off");
            return { kind: "modes", modes: { slow: seconds } };
        }
        case "slowoff":
            return { kind: "modes", modes: { slow: null } };

        case "followers":
        case "followersmode":
        case "followmode": {
            if (["off", "no"].includes(argument)) return { kind: "modes", modes: { followers: null } };
            if (!argument || argument === "on") return { kind: "modes", modes: { followers: 0 } };

            const seconds = parseDuration(argument, 60);
            if (seconds === null) throw new UsageError("Uso: /followers [10m, 1h, 1d...] o /followers off");
            return { kind: "modes", modes: { followers: Math.floor(seconds / 60) } };
        }
        case "followersoff":
            return { kind: "modes", modes: { followers: null } };

        case "subscribers":
        case "subs":
        case "submode":
        case "subscribersmode":
        case "subsmode":
            return { kind: "modes", modes: { subscribers: readSwitch(argument) } };
        case "subscribersoff":
        case "subsoff":
            return { kind: "modes", modes: { subscribers: false } };

        case "emoteonly":
        case "emotemode":
        case "emotesonly":
        case "emotes":
            return { kind: "modes", modes: { emotes: readSwitch(argument) } };
        case "emoteonlyoff":
        case "emotesoff":
            return { kind: "modes", modes: { emotes: false } };

        case "uniquechat":
        case "uniquemode":
        case "unique":
        case "r9kbeta":
            return { kind: "modes", modes: { unique: readSwitch(argument) } };
        case "uniquechatoff":
        case "uniqueoff":
        case "r9kbetaoff":
            return { kind: "modes", modes: { unique: false } };

        case "shield":
        case "shieldmode":
            return { kind: "shield", active: readSwitch(argument) };
        case "shieldoff":
            return { kind: "shield", active: false };

        case "clear":
            return { kind: "clear" };

        case "announcement":
        case "announce":
        case "anuncio": {
            // El color es opcional: si la primera palabra no es uno, es parte del mensaje.
            const [first, more] = firstWord(rest);
            const color = announcementColor(first);
            const text = color ? more : rest;

            if (!text) throw new UsageError("Uso: /announcement [blue|green|orange|purple] <mensaje>");
            return { kind: "announcement", color: color ?? "primary", text };
        }

        case "pin":
        case "fijar": {
            const [first, more] = firstWord(rest);
            const seconds = durationWithUnit(first);
            const text = seconds === null ? rest : more;

            if (!text) throw new UsageError("Uso: /pin [30s…30m] <mensaje>");
            return { kind: "pin", seconds: seconds ?? undefined, text };
        }

        case "ban": {
            const [user, reason] = userAndRest(rest, "/ban <usuario> [motivo]");
            return { kind: "ban", user, reason };
        }
        case "timeout":
        case "to": {
            const [user, more] = userAndRest(rest, "/timeout <usuario> [duración] [motivo]");
            // La duración es opcional: si la siguiente palabra no lo es, empieza el motivo.
            const [first, reason] = firstWord(more ?? "");
            const seconds = first ? parseDuration(first, 1) : null;

            return seconds === null
                ? { kind: "timeout", user, seconds: DEFAULT_TIMEOUT, reason: more }
                : { kind: "timeout", user, seconds, reason: reason || undefined };
        }
        case "warn": {
            const [user, reason] = userAndRest(rest, "/warn <usuario> <motivo>");
            if (!reason) throw new UsageError("Uso: /warn <usuario> <motivo>");
            return { kind: "warn", user, reason };
        }
        case "shoutout":
        case "so":
            return { kind: "shoutout", channel: userAndRest(rest, "/shoutout <canal>")[0] };
        case "marker":
        case "marcador":
            return { kind: "marker", note: rest || undefined };
        case "commercial":
        case "ad":
        case "ads": {
            const length = rest ? parseDuration(rest, 1) : 30;
            if (length === null) throw new UsageError("Uso: /commercial [30, 60, 90, 120, 150 o 180]");
            return { kind: "commercial", length };
        }
        case "raid":
            return { kind: "raid", channel: userAndRest(rest, "/raid <canal>")[0] };
        case "unraid":
            return { kind: "unraid" };
        case "vip":
        case "unvip":
            return { kind: "vip", user: userAndRest(rest, `/${name} <usuario>`)[0], on: name === "vip" };
        case "mod":
        case "unmod":
            return { kind: "mod", user: userAndRest(rest, `/${name} <usuario>`)[0], on: name === "mod" };
        case "clip":
            return { kind: "clip" };

        case "unban":
        case "untimeout": {
            const [user] = userAndRest(rest, "/unban <usuario>");
            return { kind: "unban", user };
        }
    }

    // Como en Twitch: /announceblue, /announcegreen...
    const color = name.startsWith("announce") ? announcementColor(name.slice("announce".length)) : null;
    if (color) {
        if (!rest) throw new UsageError(`Uso: /${name} <mensaje>`);
        return { kind: "announcement", color, text: rest };
    }

    throw new UsageError(`El comando /${name} no existe. Escribe / para ver los comandos.`);
}

/** Lo que ha pasado en una plataforma. */
export type CommandResult = {
    platform: string;
    success: boolean;
    message?: string;
    error?: string;
    /** Página donde hacerlo, si la plataforma no deja hacerlo desde aquí. */
    link?: string;
};
