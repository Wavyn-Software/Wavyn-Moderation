// src/lib/chat/chatSuggestions.ts

import { type AnnouncementColor, suggestCommands } from "@/shared/ChatCommands";
import type { Platform } from "@/shared/Platform";
import type { StreamCategory } from "@/shared/StreamInfo";

/** Colores de los anuncios de Twitch, como se ven en su chat. */
export const ANNOUNCEMENT_COLORS: readonly { color: AnnouncementColor; label: string; value: string }[] = [
    { color: "primary", label: "Color del canal", value: "#9146ff" },
    { color: "blue", label: "Azul", value: "#00b5d6" },
    { color: "green", label: "Verde", value: "#00db84" },
    { color: "orange", label: "Naranja", value: "#ffb31a" },
    { color: "purple", label: "Morado", value: "#c86bff" }
];

/** Una sugerencia del campo del chat: un comando, un usuario, un color de anuncio o una categoría. */
export interface ChatSuggestion {
    key: string;
    label: string;
    /** Lo que va detrás (los argumentos del comando). */
    usage?: string;
    description?: string;
    /** El texto del campo al elegirla. */
    apply: string;
    /** Al elegirla no se sugiere nada más hasta seguir escribiendo (p. ej., el anuncio sin color). */
    close?: boolean;
    /** Muestra de color (los colores de los anuncios). */
    swatch?: string;
    /** Imágenes de la categoría en cada plataforma. */
    images?: { platform: Platform; url: string }[];
    /** Un usuario del chat de una plataforma (su foto, con el borde del color de la plataforma). */
    user?: Chatter;
}

/** Alguien que ha escrito en el chat de una plataforma. */
export interface Chatter {
    name: string;
    platform: Platform;
    avatar?: string;
}

/** El anuncio y su primer argumento, mientras se escribe: el color. */
const ANNOUNCEMENT_COMMAND = /^\/(announcement|announce|anuncio)\s+(\S*)$/i;

/** La categoría que se escribe tras /category, o null si no es ese comando. */
export function categoryQuery(text: string): string | null {
    const match = /^\/(category|game|categoria)\s+(.*)$/i.exec(text);

    return match ? match[2].trim() : null;
}

/** Las categorías encontradas en cada plataforma, juntas las que tienen el mismo nombre. */
export function categorySuggestions(text: string, found: Partial<Record<Platform, StreamCategory[]>>): ChatSuggestion[] {
    const command = /^\/\S+/.exec(text)?.[0] ?? "/category";
    const byName = new Map<string, ChatSuggestion>();

    for (const [platform, categories] of Object.entries(found) as [Platform, StreamCategory[]][]) {
        for (const category of categories) {
            const key = category.name.toLowerCase();
            const suggestion = byName.get(key) ?? {
                key: `category-${key}`,
                label: category.name,
                apply: `${command} ${category.name}`,
                close: true,
                images: []
            };

            if (category.imageUrl) suggestion.images?.push({ platform, url: category.imageUrl });
            byName.set(key, suggestion);
        }
    }

    return [...byName.values()].slice(0, MAX_USERS);
}

const MAX_USERS = 8;

/** Comandos cuyo primer argumento es un usuario o un canal. */
const USER_COMMAND_NAMES = "ban|timeout|to|unban|untimeout|warn|vip|unvip|mod|unmod|so|shoutout|raid";
const USER_COMMAND = new RegExp(`^\\/(${USER_COMMAND_NAMES})\\s+(@?)(\\S*)$`, "i");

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

/** Lo que se sugiere para lo escrito: los comandos al empezar por "/" y los usuarios al escribir "@" o tras /ban, /vip... */
export function getSuggestions(text: string, chatters: readonly Chatter[]): ChatSuggestion[] {
    const commands = suggestCommands(text);

    if (commands.length > 0) {
        return commands.map(command => ({
            key: `/${command.name}`,
            label: `/${command.name}`,
            usage: command.usage,
            description: command.description,
            apply: `/${command.name} `
        }));
    }

    const announcement = ANNOUNCEMENT_COMMAND.exec(text);

    if (announcement) {
        const typed = announcement[2].toLowerCase();
        const start = `/${announcement[1]} `;
        const colors = ANNOUNCEMENT_COLORS.filter(({ color }) => color !== "primary")
            .filter(({ color }) => color.startsWith(typed) && color !== typed)
            .map(({ color, label, value }) => ({
                key: `color-${color}`,
                label: color,
                description: label,
                swatch: value,
                apply: `${start}${color} `
            }));

        if (typed !== "") return colors;

        const primary = ANNOUNCEMENT_COLORS.find(({ color }) => color === "primary");

        return [
            {
                key: "color-none",
                label: "Sin color",
                description: "El color del canal",
                swatch: primary?.value,
                apply: start,
                close: true
            },
            ...colors
        ];
    }

    const command = USER_COMMAND.exec(text);
    const mention = command ? null : /(^|\s)@(\S*)$/.exec(text);
    const typed = command?.[3] ?? mention?.[2];

    if (typed === undefined) return [];

    const prefix = typed.toLowerCase();
    const start = text.length - typed.length;

    return chatters
        .filter(({ name }) => name.toLowerCase().startsWith(prefix) && name.toLowerCase() !== prefix)
        .slice(0, MAX_USERS)
        .map(chatter => ({
            key: `@${chatter.platform}-${chatter.name}`,
            label: `@${chatter.name}`,
            apply: `${text.slice(0, start)}${chatter.name} `,
            user: chatter
        }));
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
