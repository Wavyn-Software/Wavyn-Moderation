// src/lib/chat/chatSuggestions.ts

import { suggestCommands } from "@/shared/ChatCommands";

/** Una sugerencia del campo del chat: un comando o un usuario. */
export interface ChatSuggestion {
    key: string;
    label: string;
    /** Lo que va detrás (los argumentos del comando). */
    usage?: string;
    description?: string;
    /** El texto del campo al elegirla. */
    apply: string;
}

const MAX_USERS = 8;

/** Comandos cuyo primer argumento es un usuario o un canal. */
const USER_COMMAND = /^\/(ban|timeout|to|unban|untimeout|warn|vip|unvip|mod|unmod|so|shoutout|raid)\s+(@?)(\S*)$/i;

/** Lo que se sugiere para lo escrito: los comandos al empezar por "/" y los usuarios al escribir "@" o tras /ban, /vip... */
export function getSuggestions(text: string, chatters: readonly string[]): ChatSuggestion[] {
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

    const command = USER_COMMAND.exec(text);
    const mention = command ? null : /(^|\s)@(\S*)$/.exec(text);
    const typed = command?.[3] ?? mention?.[2];

    if (typed === undefined) return [];

    const prefix = typed.toLowerCase();
    const start = text.length - typed.length;

    return chatters
        .filter(name => name.toLowerCase().startsWith(prefix) && name.toLowerCase() !== prefix)
        .slice(0, MAX_USERS)
        .map(name => ({ key: `@${name}`, label: `@${name}`, apply: `${text.slice(0, start)}${name} ` }));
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
