// src/hooks/useLiveChat.ts

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { ChatStatus } from "@/lib/chat/connection";
import { decorateMessage } from "@/lib/chat/fragments";
import { connectKickChat } from "@/lib/chat/kick";
import { connectAutoMod, connectTwitchChat } from "@/lib/chat/twitch";
import { connectYouTubeChat } from "@/lib/chat/youtube";
import SevenTVEmoteService, { type SevenTVEmote } from "@/services/SevenTVEmoteService";
import type { AutoModMessage } from "@/shared/AutoModMessage";
import type { ChatMessage } from "@/shared/ChatMessage";
import { Platform } from "@/shared/Platform";
import type { Channel, Channels } from "@/shared/Profile";

const MAX_MESSAGES = 300;

/** Los cambios se aplican juntos: en un chat rápido no se vuelve a dibujar con cada mensaje. */
const FLUSH_MS = 100;

const CONNECT = {
    [Platform.Twitch]: connectTwitchChat,
    [Platform.Kick]: connectKickChat,
    [Platform.YouTube]: connectYouTubeChat
};

type Change = (messages: ChatMessage[]) => ChatMessage[];
type EmoteMap = Map<string, SevenTVEmote>;

/** El estado de cada plataforma; sin él, no se está leyendo su chat. */
export type ChatStatuses = Partial<Record<Platform, ChatStatus>>;

/** Un canal que solo cambia cuando cambia de verdad (el perfil se vuelve a pedir y trae objetos nuevos). */
function useChannel(channel: Channel | null, enabled: boolean): Channel | null {
    const { id, login, name, avatarUrl } = channel ?? {};

    return useMemo(
        () => (enabled && id !== undefined && login !== undefined && name !== undefined ? { id, login, name, avatarUrl } : null),
        [enabled, id, login, name, avatarUrl]
    );
}

/** Une los chats de las plataformas activas en una sola lista, en orden cronológico. */
export default function useLiveChat(channels: Channels, enabled: Record<Platform, boolean>) {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [statuses, setStatuses] = useState<ChatStatuses>({});
    const [heldMessages, setHeldMessages] = useState<AutoModMessage[]>([]);

    const changes = useRef<Change[]>([]);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

    const change = useCallback((apply: Change) => {
        changes.current.push(apply);

        timer.current ??= setTimeout(() => {
            const pending = changes.current;

            changes.current = [];
            timer.current = undefined;
            setMessages(current => pending.reduce((result, next) => next(result), current));
        }, FLUSH_MS);
    }, []);

    useEffect(
        () => () => {
            clearTimeout(timer.current);
            timer.current = undefined;
        },
        []
    );

    const remove = useCallback((id: string) => change(current => current.filter(message => message.id !== id)), [change]);

    const removeByUserId = useCallback(
        (platform: Platform, userId: string) =>
            change(current => current.filter(message => message.platform !== platform || message.user.id !== userId)),
        [change]
    );

    const clear = useCallback(() => change(() => []), [change]);

    const resolveHeld = useCallback((id: string) => setHeldMessages(current => current.filter(message => message.id !== id)), []);

    const connect = useCallback(
        (platform: Platform, channel: Channel | null) => {
            if (!channel) return undefined;

            const clearPlatform = () => change(current => current.filter(message => message.platform !== platform));

            const disconnect = CONNECT[platform](channel, {
                onMessage: message =>
                    change(current => {
                        if (current.some(item => item.id === message.id)) return current;

                        const next = [...current, message];
                        // YouTube llega con retraso: puede ir antes que otros ya recibidos.
                        if ((current.at(-1)?.timestamp ?? 0) > message.timestamp) next.sort((a, b) => a.timestamp - b.timestamp);

                        return next.slice(-MAX_MESSAGES);
                    }),
                onDelete: remove,
                onDeleteUser: userId => removeByUserId(platform, userId),
                onClear: clearPlatform,
                onStatus: status => setStatuses(current => ({ ...current, [platform]: status }))
            });

            return () => {
                disconnect();
                clearPlatform();
                setStatuses(current => ({ ...current, [platform]: undefined }));
            };
        },
        [change, remove, removeByUserId]
    );

    const twitch = useChannel(channels.twitch, enabled.twitch);
    const kick = useChannel(channels.kick, enabled.kick);
    const youtube = useChannel(channels.youtube, enabled.youtube);

    useEffect(() => connect(Platform.Twitch, twitch), [connect, twitch]);
    useEffect(() => connect(Platform.Kick, kick), [connect, kick]);
    useEffect(() => connect(Platform.YouTube, youtube), [connect, youtube]);

    useEffect(() => {
        if (!twitch) return;

        const disconnect = connectAutoMod(twitch, {
            onHeld: message =>
                setHeldMessages(current => (current.some(item => item.id === message.id) ? current : [...current, message])),
            onResolved: resolveHeld
        });

        return () => {
            disconnect();
            setHeldMessages([]);
        };
    }, [twitch, resolveHeld]);

    const twitchEmotes = useSevenTVEmotes(Platform.Twitch, twitch?.id);
    const kickEmotes = useSevenTVEmotes(Platform.Kick, kick?.id);

    // Cada mensaje se decora una vez (y otra si cambian los emotes): así los ya dibujados son los mismos objetos.
    const decorated = useMemo(() => {
        const cache = new WeakMap<ChatMessage, ChatMessage>();
        const emotes: Record<Platform, EmoteMap | null> = {
            [Platform.Twitch]: twitchEmotes,
            [Platform.Kick]: kickEmotes,
            [Platform.YouTube]: null
        };

        return (message: ChatMessage) => {
            let result = cache.get(message);

            if (!result) {
                result = decorateMessage(message, { emotes: emotes[message.platform], parseLinks: true });
                cache.set(message, result);
            }

            return result;
        };
    }, [twitchEmotes, kickEmotes]);

    return {
        messages: useMemo(() => messages.map(decorated), [messages, decorated]),
        statuses,
        heldMessages,
        resolveHeld,
        remove,
        removeByUserId,
        clear
    };
}

/** Los emotes 7TV del canal y los globales. */
function useSevenTVEmotes(platform: Platform, channelId: string | undefined): EmoteMap | null {
    const [emotes, setEmotes] = useState<EmoteMap | null>(null);

    useEffect(() => {
        if (!channelId) return;

        let active = true;

        void SevenTVEmoteService.load(platform, channelId).then(result => {
            if (active) setEmotes(result);
        });

        return () => {
            active = false;
            setEmotes(null);
        };
    }, [platform, channelId]);

    return emotes;
}
