// src/hooks/useLiveChat.ts

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { ChatStatus } from "@/lib/chat/connection";
import { decorateMessage } from "@wavyn/core/lib/chat/fragments";
import { connectKickChat } from "@/lib/chat/kick";
import { connectTwitchChat, connectTwitchEvents, toSource } from "@/lib/chat/twitch";
import { connectYouTubeChat } from "@/lib/chat/youtube";
import SevenTVEmoteService, { type SevenTVEmote } from "@wavyn/core/services/SevenTVEmoteService";
import type { Activity } from "@/shared/Activity";
import type { AutoModMessage } from "@wavyn/core/shared/AutoModMessage";
import type { ChatMessage } from "@wavyn/core/shared/ChatMessage";
import type { ChatModes } from "@wavyn/core/shared/ChatModes";
import type { ModerationEntry } from "@/shared/ModerationLog";
import { Platform } from "@wavyn/core/shared/Platform";
import { type Channel, type Channels, isModeratedPlatform } from "@/shared/Profile";
import type { TwitchEvents } from "@/shared/TwitchEvents";
import type { UserMessage } from "@wavyn/core/lib/chat/userCard";

const MAX_MESSAGES = 300;
const MAX_ACTIVITY = 200;
/** Los que se recuerdan para la ficha de cada usuario, aunque ya no estén en el chat. */
const MAX_HISTORY = 5000;

/** Hasta que el chat de Twitch dice cuáles tiene. */
const NO_MODES: ChatModes = { slow: null, followers: null, subscribers: false, emotes: false, unique: false };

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

/** Los avisos de Twitch que llegan además del chat. */
interface TwitchEventsState {
    /** Null hasta saber cuáles llegan. */
    available: TwitchEvents | null;
    /** Por qué no llega ninguno. */
    error?: string;
}

/**
 * Una acción de moderación. `complete`: con quién la ha hecho; si la cuenta no tiene permiso para saberlo, solo se sabe lo
 * que se ve en el chat.
 */
export type ModerationHandler = (entry: ModerationEntry, complete: boolean) => void;

/** Une los chats de las plataformas activas en una sola lista, en orden cronológico. */
export default function useLiveChat(
    channels: Channels,
    enabled: Record<Platform, boolean>,
    /** No debe cambiar entre renders. */
    onModeration?: ModerationHandler
) {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [statuses, setStatuses] = useState<ChatStatuses>({});
    const [heldMessages, setHeldMessages] = useState<AutoModMessage[]>([]);

    /** Lo más reciente, primero. No depende de los mensajes: borrar uno no lo quita de aquí. */
    const [activity, setActivity] = useState<Activity[]>([]);

    const [events, setEvents] = useState<TwitchEventsState>({ available: null });
    /** Twitch no avisa de las acciones de moderación: se usan las que se ven en el chat. */
    const limited = useRef(false);

    /** Los modos del chat de Twitch; null si no se está leyendo. */
    const [modes, setModes] = useState<ChatModes | null>(null);
    /** El último aviso del modo escudo. */
    const [shield, setShield] = useState<boolean | null>(null);

    const changeModes = useCallback(
        (changed: Partial<ChatModes>) => setModes(current => ({ ...NO_MODES, ...current, ...changed })),
        []
    );

    /** El chat de Twitch es compartido: los mensajes de las demás plataformas también llevan su canal. */
    const shared = useRef(false);

    const history = useRef<(UserMessage & { platform: Platform; userId: string })[]>([]);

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

    const addActivity = useCallback(
        (item: Activity) =>
            setActivity(current =>
                current.some(({ id }) => id === item.id)
                    ? current
                    : [item, ...current].sort((a, b) => b.timestamp - a.timestamp).slice(0, MAX_ACTIVITY)
            ),
        []
    );

    const remove = useCallback(
        (id: string) => {
            for (const item of history.current) if (item.id === id) item.deleted = true;
            change(current => current.filter(message => message.id !== id));
        },
        [change]
    );

    const removeByUserId = useCallback(
        (platform: Platform, userId: string) => {
            for (const item of history.current) if (item.platform === platform && item.userId === userId) item.deleted = true;
            change(current => current.filter(message => message.platform !== platform || message.user.id !== userId));
        },
        [change]
    );

    const clear = useCallback(() => change(() => []), [change]);

    const resolveHeld = useCallback((id: string) => setHeldMessages(current => current.filter(message => message.id !== id)), []);

    const connect = useCallback(
        (platform: Platform, channel: Channel | null) => {
            if (!channel) return undefined;

            const clearPlatform = () => change(current => current.filter(message => message.platform !== platform));

            const disconnect = CONNECT[platform](channel, {
                onMessage: received => {
                    if (platform === Platform.Twitch) shared.current = received.source !== undefined;

                    const message = shared.current ? { source: toSource(channel), ...received } : received;

                    const text = message.fragments?.map(fragment => fragment.text).join("");

                    if (text && !history.current.some(({ id }) => id === message.id)) {
                        history.current.push({
                            id: message.id,
                            platform,
                            userId: message.user.id,
                            at: message.timestamp,
                            text,
                            deleted: false
                        });
                        // De sobra en sobra: quitarlos de uno en uno movería toda la lista con cada mensaje.
                        if (history.current.length > MAX_HISTORY * 1.2) history.current = history.current.slice(-MAX_HISTORY);
                    }

                    // Las recompensas reclamadas tienen su propio historial.
                    if (message.event && message.event.kind !== "redemption") {
                        addActivity({
                            id: message.id,
                            platform,
                            kind: message.event.kind,
                            text: message.event.text,
                            detail: text || undefined,
                            timestamp: message.timestamp
                        });
                    }

                    change(current => {
                        if (current.some(item => item.id === message.id)) return current;

                        const next = [...current, message];
                        // YouTube llega con retraso: puede ir antes que otros ya recibidos.
                        if ((current.at(-1)?.timestamp ?? 0) > message.timestamp) next.sort((a, b) => a.timestamp - b.timestamp);

                        return next.slice(-MAX_MESSAGES);
                    });
                },
                onActivity: item => addActivity({ ...item, platform }),
                onModeration: entry => {
                    if (!isModeratedPlatform(platform)) return;
                    if (platform === Platform.Kick || entry.action === "redemption") onModeration?.({ ...entry, platform }, true);
                    else if (limited.current) onModeration?.({ ...entry, platform }, false);
                },
                onModes: changeModes,
                onDelete: remove,
                onDeleteUser: userId => removeByUserId(platform, userId),
                onClear: clearPlatform,
                onStatus: status => setStatuses(current => ({ ...current, [platform]: status }))
            });

            return () => {
                disconnect();
                if (platform === Platform.Twitch) {
                    shared.current = false;
                    setModes(null);
                }
                clearPlatform();
                setActivity(current => current.filter(item => item.platform !== platform));
                setStatuses(current => ({ ...current, [platform]: undefined }));
            };
        },
        [change, remove, removeByUserId, addActivity, changeModes, onModeration]
    );

    const twitch = useChannel(channels.twitch, enabled.twitch);
    const kick = useChannel(channels.kick, enabled.kick);
    const youtube = useChannel(channels.youtube, enabled.youtube);

    useEffect(() => connect(Platform.Twitch, twitch), [connect, twitch]);
    useEffect(() => connect(Platform.Kick, kick), [connect, kick]);
    useEffect(() => connect(Platform.YouTube, youtube), [connect, youtube]);

    useEffect(() => {
        if (!twitch) return;

        const disconnect = connectTwitchEvents(twitch, {
            onHeld: message =>
                setHeldMessages(current => (current.some(item => item.id === message.id) ? current : [...current, message])),
            onResolved: resolveHeld,
            onFollow: item => addActivity({ ...item, platform: Platform.Twitch }),
            onModeration: entry => onModeration?.({ ...entry, platform: Platform.Twitch }, true),
            onShield: setShield,
            onAvailable: (available, error) => {
                limited.current = !available?.moderation;
                setEvents({ available, error });
            }
        });

        return () => {
            disconnect();
            limited.current = false;
            setHeldMessages([]);
            setEvents({ available: null });
            setShield(null);
        };
    }, [twitch, resolveHeld, addActivity, onModeration]);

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

    /** Lo que ha escrito un usuario, de lo más reciente a lo más antiguo. */
    const getUserMessages = useCallback(
        (platform: Platform, userId: string): UserMessage[] =>
            history.current.filter(item => item.platform === platform && item.userId === userId).reverse(),
        []
    );

    return {
        getUserMessages,
        messages: useMemo(() => messages.map(decorated), [messages, decorated]),
        statuses,
        heldMessages,
        activity,
        events,
        modes,
        changeModes,
        shield,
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
