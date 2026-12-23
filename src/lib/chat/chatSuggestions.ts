// src/lib/chat/chatSuggestions.ts

import { type CommandParam, commandParams } from "@/lib/chat/slashCommands";
import { type AnnouncementColor, suggestCommands } from "@/shared/ChatCommands";
import type { Platform } from "@wavyn/core/shared/Platform";
import type { StreamCategory } from "@/shared/StreamInfo";

/** Colores de los anuncios de Twitch, como se ven en su chat. */
export const ANNOUNCEMENT_COLORS: readonly { color: AnnouncementColor; label: string; value: string }[] = [
    { color: "primary", label: "Color del canal", value: "#9146ff" },
    { color: "blue", label: "Azul", value: "#00b5d6" },
    { color: "green", label: "Verde", value: "#00db84" },
    { color: "orange", label: "Naranja", value: "#ffb31a" },
    { color: "purple", label: "Morado", value: "#c86bff" }
];

/** Una sugerencia del campo del chat: un comando, un usuario, una categoría, un color de anuncio o una opción. */
export interface ChatSuggestion {
    key: string;
    label: string;
    /** Los parámetros del comando, que se muestran en bloques. */
    params?: readonly CommandParam[];
    description?: string;
    /** El texto del campo al elegirla; en un parámetro de un comando, su valor. */
    apply: string;
    /** Muestra de color (los colores de los anuncios). */
    swatch?: string;
    /** Portadas de la categoría en cada plataforma. */
    images?: { platform: Platform; url: string }[];
    /** Solo lo puede hacer el dueño del canal, y no es el de ningún chat seleccionado. */
    locked?: boolean;
    /** Un usuario del chat de una plataforma (su foto, con el borde del color de la plataforma). */
    user?: Chatter;
}

/** Alguien que ha escrito en el chat de una plataforma. */
export interface Chatter {
    name: string;
    platform: Platform;
    avatar?: string;
}

const MAX_SUGGESTIONS = 8;

/** Comandos cuyo primer argumento es un usuario o un canal. */
const USER_COMMAND_NAMES = "ban|timeout|to|unban|untimeout|warn|vip|unvip|mod|unmod|so|shoutout|raid";

/** El usuario al que va un comando (/ban @pepe ...), o null si el comando no es sobre un usuario. */
export function commandUser(text: string): string | null {
    const match = new RegExp(`^\\/(${USER_COMMAND_NAMES})\\s+@?(\\S+)`, "i").exec(text);

    return match ? match[2].toLowerCase() : null;
}

/**
 * Las plataformas a las que va un comando sobre un usuario: solo la de ese usuario, la elegida en la lista o, escrito a
 * mano, donde ha escrito por última vez (con el mismo nombre en Twitch y en Kick son dos usuarios distintos). Si no ha
 * escrito en ninguna, a todas.
 */
export function commandPlatforms<T extends Platform>(
    text: string,
    targets: readonly T[],
    chatters: readonly Chatter[],
    picked: Chatter | null
): T[] {
    const user = commandUser(text);
    if (!user) return [...targets];

    const chatter =
        picked && picked.name.toLowerCase() === user && targets.some(target => target === picked.platform)
            ? picked
            : chatters.find(({ name, platform }) => name.toLowerCase() === user && targets.some(target => target === platform));
    const platform = chatter && targets.find(target => target === chatter.platform);

    return platform ? [platform] : [...targets];
}

/** Lo que se sugiere para lo escrito: los comandos al empezar por "/" y los usuarios al escribir "@". */
export function getSuggestions(text: string, chatters: readonly Chatter[]): ChatSuggestion[] {
    const commands = suggestCommands(text);

    if (commands.length > 0) {
        return commands.map(command => ({
            key: `/${command.name}`,
            label: `/${command.name}`,
            params: commandParams(command),
            description: command.description,
            apply: `/${command.name} `
        }));
    }

    const mention = /(^|\s)@(\S*)$/.exec(text);
    if (!mention) return [];

    const start = text.length - mention[2].length;

    return userSuggestions(mention[2], chatters).map(suggestion => ({
        ...suggestion,
        apply: `${text.slice(0, start)}${suggestion.apply} `
    }));
}

/** Los usuarios de los dos chats que empiezan por lo escrito: con el mismo nombre en Twitch y Kick, uno de cada. */
function userSuggestions(typed: string, chatters: readonly Chatter[]): ChatSuggestion[] {
    const prefix = typed.replace(/^@/, "").toLowerCase();

    return chatters
        .filter(({ name }) => name.toLowerCase().startsWith(prefix) && name.toLowerCase() !== prefix)
        .slice(0, MAX_SUGGESTIONS)
        .map(chatter => ({
            key: `@${chatter.platform}-${chatter.name}`,
            label: `@${chatter.name}`,
            apply: chatter.name,
            user: chatter
        }));
}

/** Las categorías encontradas en cada plataforma, juntas las que tienen el mismo nombre. */
function categorySuggestions(found: Partial<Record<Platform, StreamCategory[]>>): ChatSuggestion[] {
    const byName = new Map<string, ChatSuggestion>();

    for (const [platform, categories] of Object.entries(found) as [Platform, StreamCategory[]][]) {
        for (const category of categories) {
            const key = category.name.toLowerCase();
            const suggestion = byName.get(key) ?? {
                key: `category-${key}`,
                label: category.name,
                apply: category.name,
                images: []
            };

            if (category.imageUrl) suggestion.images?.push({ platform, url: category.imageUrl });
            byName.set(key, suggestion);
        }
    }

    return [...byName.values()].slice(0, MAX_SUGGESTIONS);
}

/** Lo que se sugiere en un parámetro de un comando escrito en bloques; `apply` es su valor. */
export function paramSuggestions(
    param: CommandParam,
    typed: string,
    chatters: readonly Chatter[],
    categories: Partial<Record<Platform, StreamCategory[]>>
): ChatSuggestion[] {
    const prefix = typed.trim().toLowerCase();

    switch (param.kind) {
        case "user":
            return userSuggestions(typed, chatters);

        case "category":
            return prefix ? categorySuggestions(categories) : [];

        case "color": {
            const colors = ANNOUNCEMENT_COLORS.filter(({ color }) => color !== "primary")
                .filter(({ color }) => color.startsWith(prefix) && color !== prefix)
                .map(({ color, label, value }) => ({
                    key: `color-${color}`,
                    label: color,
                    description: label,
                    swatch: value,
                    apply: color
                }));
            const primary = ANNOUNCEMENT_COLORS.find(({ color }) => color === "primary");

            if (prefix) return colors;

            return [
                {
                    key: "color-none",
                    label: "Sin color",
                    description: "El color del canal",
                    swatch: primary?.value,
                    apply: ""
                },
                ...colors
            ];
        }

        case "choice":
            return (param.options ?? [])
                .filter(option => option.startsWith(prefix) && option !== prefix)
                .map(option => ({
                    key: `option-${option}`,
                    // Con su equivalencia (10 min), esta en negrita y el valor (600) a la derecha
                    label: param.labels?.[option] ?? option,
                    description: param.labels?.[option] ? `${option} s` : undefined,
                    apply: option
                }));

        default:
            return [];
    }
}

/** Los mensajes y comandos enviados, para repetirlos con ↑ y ↓. Se mantiene al cambiar de página. */
const HISTORY: string[] = [];
const MAX_HISTORY = 30;

export function rememberSent(text: string) {
    if (HISTORY[HISTORY.length - 1] === text) return;

    HISTORY.push(text);
    if (HISTORY.length > MAX_HISTORY) HISTORY.shift();
}

/** El enviado `back` posiciones atrás (1, el último), o undefined si no hay tantos. */
export function sentBefore(back: number): string | undefined {
    return HISTORY[HISTORY.length - back];
}
