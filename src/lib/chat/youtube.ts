// src/lib/chat/youtube.ts

import { ApiError, apiRequest } from "@wavyn/core/lib/api";
import { t } from "@wavyn/core/i18n";
import type { ChatHandlers, Disconnect } from "@/lib/chat/connection";
import type { ChatMessage } from "@wavyn/core/shared/ChatMessage";
import { Platform } from "@wavyn/core/shared/Platform";
import type { Channel } from "@/shared/Profile";

/**
 * Cada consulta gasta 5 de las 10.000 unidades diarias que YouTube da a toda la aplicación (no a cada usuario), así que
 * no se pregunta tan a menudo como permite.
 */
const MIN_POLL_MS = 10_000;
/** Sin directo: cada cuánto se comprueba si ha empezado. */
const OFFLINE_POLL_MS = 60_000;
const ERROR_POLL_MS = 30_000;

export interface YouTubeItem {
    id: string;
    snippet: {
        type: string;
        liveChatId: string;
        publishedAt?: string;
        displayMessage?: string;
        messageDeletedDetails?: { deletedMessageId: string };
        userBannedDetails?: { bannedUserDetails: { channelId: string } };
        superChatDetails?: { amountDisplayString?: string; userComment?: string };
    };
    authorDetails?: {
        channelId: string;
        displayName: string;
        profileImageUrl?: string;
        isChatOwner?: boolean;
        isChatModerator?: boolean;
        isChatSponsor?: boolean;
    };
}

interface ChatPage {
    items: YouTubeItem[];
    nextPageToken: string | null;
    pollingIntervalMs: number;
    ended: boolean;
}

/** El mensaje de un elemento del chat, o null si no se muestra. */
export function toMessage({ id, snippet, authorDetails }: YouTubeItem): ChatMessage | null {
    if (!authorDetails) return null;

    const name = authorDetails.displayName;
    const message: ChatMessage = {
        id,
        platform: Platform.YouTube,
        user: {
            id: authorDetails.channelId,
            username: name,
            displayName: name,
            profileImageUrl: authorDetails.profileImageUrl
        },
        timestamp: Date.parse(snippet.publishedAt ?? "") || Date.now(),
        isSubscriber: authorDetails.isChatSponsor,
        isModerator: authorDetails.isChatModerator,
        isBroadcaster: authorDetails.isChatOwner,
        liveChatId: snippet.liveChatId,
        fragments: [{ type: "text", text: snippet.displayMessage ?? "" }]
    };

    switch (snippet.type) {
        case "textMessageEvent":
            return message;
        case "superChatEvent": {
            const { amountDisplayString = "", userComment = "" } = snippet.superChatDetails ?? {};

            return {
                ...message,
                event: { kind: "other", text: t("moderation.youtube.sentASuperChat", { name, amount: amountDisplayString }) },
                fragments: userComment ? [{ type: "text", text: userComment }] : [],
                system: !userComment
            };
        }
        case "newSponsorEvent":
            return {
                ...message,
                event: { kind: "subscription", text: t("moderation.youtube.becameAMemberOfTheChannel", { name }) },
                fragments: [],
                system: true
            };
        case "memberMilestoneChatEvent":
            return { ...message, event: { kind: "resubscription", text: t("moderation.youtube.isStillAMemberOfThe", { name }) } };
        default:
            return null;
    }
}

/** Chat del directo de la propia cuenta de YouTube, por consultas periódicas a su API (a través del servidor, que tiene el token). */
export function connectYouTubeChat(_channel: Channel, handlers: ChatHandlers): Disconnect {
    let closed = false;
    let running = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** No se consulta antes de este momento, aunque se cambie de pestaña muchas veces. */
    let nextAt = 0;

    let liveChatId: string | null = null;
    let pageToken: string | null = null;

    handlers.onStatus({ state: "connecting" });

    const offline = () => {
        liveChatId = null;
        pageToken = null;
        handlers.onStatus({ state: "offline" });

        return OFFLINE_POLL_MS;
    };

    function show(item: YouTubeItem) {
        const { messageDeletedDetails, userBannedDetails } = item.snippet;

        if (messageDeletedDetails) handlers.onDelete(messageDeletedDetails.deletedMessageId);
        else if (userBannedDetails) handlers.onDeleteUser(userBannedDetails.bannedUserDetails.channelId);
        else {
            const message = toMessage(item);
            if (message) handlers.onMessage(message);
        }
    }

    /** Pide los mensajes nuevos. Devuelve cuánto esperar hasta la siguiente consulta. */
    async function poll(): Promise<number> {
        if (!liveChatId) {
            const live = await apiRequest<{ liveChatId: string | null }>("/api/youtube/live");
            if (closed) return 0;
            if (!live.liveChatId) return offline();

            liveChatId = live.liveChatId;
        }

        const query = new URLSearchParams({ liveChatId, ...(pageToken ? { pageToken } : {}) });
        const page = await apiRequest<ChatPage>(`/api/youtube/chat?${query}`);
        if (closed) return 0;

        page.items.forEach(show);
        if (page.ended) return offline();

        pageToken = page.nextPageToken;
        handlers.onStatus({ state: "online" });

        return Math.max(MIN_POLL_MS, page.pollingIntervalMs);
    }

    /** Espera tras un error, o null si repetir no lo arregla (sin sesión, sin la cuenta conectada o sin cuota). */
    function handleError(error: unknown): number | null {
        const status = error instanceof ApiError ? error.status : 0;

        if (status === 410) return offline();

        handlers.onStatus({
            state: "error",
            error: error instanceof Error ? error.message : t("moderation.youtube.cantReadTheYouTubeChat")
        });

        return [401, 403, 409, 429].includes(status) ? null : ERROR_POLL_MS;
    }

    async function run() {
        // Con la pestaña oculta no se gasta cuota: al volver se pide lo que falta (pageToken).
        if (running || closed || document.hidden) return;

        clearTimeout(timer);

        const wait = nextAt - Date.now();
        if (wait > 0) {
            timer = setTimeout(() => void run(), wait);
            return;
        }

        running = true;

        const delay = await poll().catch(error => (closed ? 0 : handleError(error)));

        running = false;
        if (closed) return;

        nextAt = delay === null ? Number.POSITIVE_INFINITY : Date.now() + delay;
        if (delay !== null) timer = setTimeout(() => void run(), delay);
    }

    const onVisibilityChange = () => {
        if (!document.hidden && Number.isFinite(nextAt)) void run();
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    void run();

    return () => {
        closed = true;
        clearTimeout(timer);
        document.removeEventListener("visibilitychange", onVisibilityChange);
    };
}
