// src/lib/chat/fragments.ts

import type { SevenTVEmote } from "@/services/SevenTVEmoteService";

import type { ChatMessage } from "@/shared/ChatMessage";
import { Platform } from "@wavyn/core/shared/Platform";
import ServicesConfig from "@/config/services";

export type ChatFragments = NonNullable<ChatMessage["fragments"]>;

export type ChatPlatformKey = "Twitch" | "Kick" | "YouTube";

export const CHAT_PLATFORM_KEYS: readonly ChatPlatformKey[] = ["Twitch", "Kick", "YouTube"];

const MAX_EMOTES_TYPES = 3;

// Banderas, teclas (1️⃣) y pictogramas con variante, tono de piel o secuencias ZWJ.
const EMOJI_REGEX =
    /(?:\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*)/gu;

const URL_REGEX = /https?:\/\/[^\s<]+|www\.[^\s<]+/gi;

export function getPlatformSettingKey(platform: Platform): ChatPlatformKey | null {
    switch (platform) {
        case Platform.Twitch:
            return "Twitch";
        case Platform.Kick:
            return "Kick";
        case Platform.YouTube:
            return "YouTube";
        default:
            return null;
    }
}

export function getMessageText(message: ChatMessage) {
    return (
        message.fragments
            ?.map(fragment => fragment.text ?? "")
            .join("")
            .trim() ?? ""
    );
}

/**
 * Un mensaje es "de emotes" cuando solo contiene entre 1 y
 * MAX_EMOTES_TYPES emotes y ningún texto.
 */
export function calculateIsEmoteType(fragments: ChatMessage["fragments"]): boolean {
    if (!fragments?.length) {
        return false;
    }

    const fragmentsCleaned = fragments.filter(fragment => fragment.type !== "text" || fragment.text.trim() !== "");

    return (
        fragmentsCleaned.length > 0 &&
        fragmentsCleaned.length <= MAX_EMOTES_TYPES &&
        fragmentsCleaned.every(fragment => fragment.type === "emote")
    );
}

function mergeTextFragments(fragments: ChatFragments): ChatFragments {
    const result: ChatFragments = [];

    for (const fragment of fragments) {
        const previous = result[result.length - 1];

        if (fragment.type === "text" && previous?.type === "text") {
            previous.text += fragment.text;
            continue;
        }

        result.push(fragment);
    }

    return result;
}

/**
 * Divide `text` usando `regex` y convierte cada coincidencia
 * en los fragmentos que devuelva `toFragments`.
 */
function splitText(text: string, regex: RegExp, toFragments: (match: string) => ChatFragments): ChatFragments {
    const fragments: ChatFragments = [];
    let lastIndex = 0;

    for (const match of text.matchAll(regex)) {
        const index = match.index ?? 0;

        if (index > lastIndex) {
            fragments.push({ type: "text", text: text.slice(lastIndex, index) });
        }

        fragments.push(...toFragments(match[0]));

        lastIndex = index + match[0].length;
    }

    if (lastIndex < text.length) {
        fragments.push({ type: "text", text: text.slice(lastIndex) });
    }

    return fragments;
}

export function parseLinksText(text: string): ChatFragments {
    return splitText(text, URL_REGEX, rawUrl => {
        // Quitamos puntuación que normalmente pertenece al texto
        // y no a la URL.
        const trailing = rawUrl.match(/[.,!?;:)\]}]+$/)?.[0] ?? "";
        const url = trailing ? rawUrl.slice(0, -trailing.length) : rawUrl;

        const fragments: ChatFragments = [];

        if (url) {
            fragments.push({
                type: "link",
                text: url,
                url: url.startsWith("www.") ? `https://${url}` : url
            });
        }

        if (trailing) {
            fragments.push({ type: "text", text: trailing });
        }

        return fragments;
    });
}

export function parse7TVText(
    text: string,
    emotes: Map<string, SevenTVEmote>,
    parseToken: (token: string) => ChatFragments = token => [{ type: "text", text: token }]
): ChatFragments {
    const fragments = splitText(text, /\S+/g, token => {
        const emote = emotes.get(token.toLowerCase());

        if (!emote) {
            return parseToken(token);
        }

        return [
            {
                type: "emote",
                id: `7tv:${emote.id}`,
                text: emote.name,
                imageUrl: emote.imageUrl
            }
        ];
    });

    return mergeTextFragments(fragments);
}

/**
 * Nombre del archivo de Twemoji para un emoji: sus code points en hexadecimal.
 * Como hace Twemoji, el selector de variante (U+FE0F) se omite salvo en las
 * secuencias ZWJ (p. ej. "❤️" → "2764", pero "❤️‍🔥" → "2764-fe0f-200d-1f525").
 */
function getTwemojiCodePoints(emoji: string) {
    const characters = emoji.includes("\u200D") ? emoji : emoji.replace(/\uFE0F/g, "");

    return Array.from(characters)
        .map(character => character.codePointAt(0)?.toString(16))
        .filter((codePoint): codePoint is string => Boolean(codePoint))
        .join("-");
}

export function parseEmojiText(text: string): ChatFragments {
    const fragments = splitText(text, EMOJI_REGEX, emoji => {
        const codePoints = getTwemojiCodePoints(emoji);

        return [
            {
                type: "emote",
                id: `emoji:${codePoints}`,
                text: emoji,
                imageUrl: `${ServicesConfig.twemoji}/${codePoints}.png`
            }
        ];
    });

    return mergeTextFragments(fragments);
}

interface DecorateOptions {
    emotes: Map<string, SevenTVEmote> | null;
    parseLinks?: boolean;
}

/**
 * Añade los emotes 7TV, enlaces y emojis Unicode a un mensaje
 * únicamente para su representación. El mensaje original no se modifica.
 */
export function decorateMessage(message: ChatMessage, { emotes, parseLinks = false }: DecorateOptions) {
    if (!message.fragments?.length) {
        return { ...message, isEmoteType: false };
    }

    const parseToken = parseLinks ? parseLinksText : undefined;
    const fragments: ChatFragments = [];

    for (const fragment of message.fragments) {
        // Los emotes nativos, mentions y links no se modifican.
        if (fragment.type !== "text") {
            fragments.push(fragment);
            continue;
        }

        const parsed = emotes
            ? parse7TVText(fragment.text, emotes, parseToken)
            : (parseToken?.(fragment.text) ?? [{ type: "text" as const, text: fragment.text }]);

        for (const parsedFragment of parsed) {
            if (parsedFragment.type === "text") {
                fragments.push(...parseEmojiText(parsedFragment.text));
            } else {
                fragments.push(parsedFragment);
            }
        }
    }

    return { ...message, fragments, isEmoteType: calculateIsEmoteType(fragments) };
}
