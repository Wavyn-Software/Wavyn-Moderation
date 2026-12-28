// src/hooks/useModerationLog.ts

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { t } from "@wavyn/core/i18n";
import type { ModerationHandler } from "@/hooks/useLiveChat";
import { ApiError, apiRequest } from "@wavyn/core/lib/api";
import {
    isSameRedemption,
    MAX_LOG_ENTRIES,
    MODERATION_ACTIONS,
    type ModerationCategory,
    type ModerationEntry,
    type ModerationLogResponse
} from "@/shared/ModerationLog";
import { type Channels, MODERATED_PLATFORMS } from "@/shared/Profile";

const MAX_LIVE = 500;

/** Lo que pasa se guarda junto cada poco, no con una petición por acción. */
const SAVE_MS = 2000;
const MAX_ATTEMPTS = 5;

interface LogFilter {
    before?: number;
    category?: ModerationCategory;
    targetId?: string;
}

export function fetchModerationLog(channels: Partial<Channels>, filter: LogFilter) {
    const params = new URLSearchParams();

    for (const platform of MODERATED_PLATFORMS) {
        const channel = channels[platform];
        if (channel) params.append("channel", `${platform}:${channel.id}`);
    }
    for (const [key, value] of Object.entries(filter)) if (value !== undefined) params.set(key, String(value));

    return apiRequest<ModerationLogResponse>(`/api/moderation/log?${params}`);
}

/** Guarda en el servidor las acciones que llegan, también las que falten al cerrar la página. */
function useSave(channels: Channels) {
    const pending = useRef<{ entry: ModerationEntry; attempts: number }[]>([]);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const initialChannels = useRef(channels);

    const flush = useCallback((closing: boolean) => {
        clearTimeout(timer.current);
        timer.current = undefined;

        const items = pending.current;
        pending.current = [];

        for (const platform of MODERATED_PLATFORMS) {
            const channelId = initialChannels.current[platform]?.id;
            const own = items.filter(({ entry }) => entry.platform === platform);

            for (let index = 0; channelId && index < own.length; index += MAX_LOG_ENTRIES) {
                const batch = own.slice(index, index + MAX_LOG_ENTRIES);
                const body = { platform, channelId, entries: batch.map(({ entry }) => entry) };

                apiRequest("/api/moderation/log", { method: "POST", body, keepalive: closing }).catch((error: unknown) => {
                    console.warn("[Historial] No se pudo guardar:", error);

                    // Una petición rechazada no se arregla repitiéndola.
                    if (closing || (error instanceof ApiError && error.status < 500)) return;

                    const retry = batch
                        .map(({ entry, attempts }) => ({ entry, attempts: attempts + 1 }))
                        .filter(({ attempts }) => attempts < MAX_ATTEMPTS);
                    if (retry.length === 0) return;

                    pending.current.push(...retry);
                    timer.current ??= setTimeout(() => flush(false), SAVE_MS * 2 ** retry[0].attempts);
                });
            }
        }
    }, []);

    useEffect(() => {
        const close = () => flush(true);

        window.addEventListener("pagehide", close);

        return () => {
            window.removeEventListener("pagehide", close);
            close();
        };
    }, [flush]);

    return useCallback(
        (entry: ModerationEntry) => {
            pending.current.push({ entry, attempts: 0 });
            timer.current ??= setTimeout(() => flush(false), SAVE_MS);
        },
        [flush]
    );
}

/** Lo que se sabe de una recompensa con lo que añade el último aviso. */
function mergeRedemption(current: ModerationEntry, next: ModerationEntry): ModerationEntry {
    const known = Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined));

    return { ...current, ...known, id: current.id };
}

/**
 * Las acciones de moderación del canal, o solo las de una sección: las guardadas antes de abrir la página y las que van
 * llegando.
 */
export default function useModerationLog(channels: Channels, initialCategory?: ModerationCategory) {
    const [openedAt] = useState(() => Date.now());

    const [live, setLive] = useState<ModerationEntry[]>([]);
    const [saved, setSaved] = useState<ModerationEntry[]>([]);
    const [more, setMore] = useState(false);
    const [loading, setLoading] = useState(true);
    const [errors, setErrors] = useState<string[]>([]);
    const [category, setCategory] = useState(initialCategory);

    /** La última petición: las respuestas de otro filtro se descartan. */
    const request = useRef(0);
    const save = useSave(channels);

    const add = useCallback<ModerationHandler>(
        (entry, complete) => {
            setLive(current => {
                if (current.some(item => isSameRedemption(item, entry))) {
                    return current.map(item => (isSameRedemption(item, entry) ? mergeRedemption(item, entry) : item));
                }
                if (current.some(({ id }) => id === entry.id)) return current;

                return [entry, ...current].sort((a, b) => b.at - a.at).slice(0, MAX_LIVE);
            });

            // Sin saber quién ha sido no se guarda: otro moderador la puede estar guardando completa.
            if (complete) save(entry);
        },
        [save]
    );

    async function load(before: number, filter: ModerationCategory | undefined, previous: ModerationEntry[]) {
        const id = ++request.current;

        setLoading(true);

        try {
            const response = await fetchModerationLog(channels, { before, category: filter });
            if (id !== request.current) return;

            setSaved([...previous, ...response.entries]);
            setMore(response.more);
            setErrors(response.errors);
        } catch (error) {
            if (id === request.current)
                setErrors([error instanceof Error ? error.message : t("moderation.moderationLog.couldntReadTheHistory")]);
        } finally {
            if (id === request.current) setLoading(false);
        }
    }

    // Solo al abrir: los canales de la página no cambian mientras está abierta.
    useEffect(() => {
        void load(openedAt, initialCategory, []);
    }, []);

    const entries = useMemo(() => {
        const actions: readonly string[] | undefined = category && MODERATION_ACTIONS[category];

        const shown = live.filter(({ action }) => !actions || actions.includes(action));
        if (category !== "rewards") return [...shown, ...saved];

        // Una de antes de abrir la página se puede aceptar o rechazar ahora: se cambia la que ya estaba.
        const updated = saved.map(item => {
            const next = shown.find(entry => isSameRedemption(entry, item));

            return next ? mergeRedemption(item, next) : item;
        });
        const added = shown.filter(entry => !saved.some(item => isSameRedemption(entry, item)));

        return [...added, ...updated].sort((a, b) => b.at - a.at);
    }, [live, saved, category]);

    return {
        entries,
        more,
        loading,
        errors,
        category,
        changeCategory: (next: ModerationCategory | undefined) => {
            setCategory(next);
            setSaved([]);
            setMore(false);
            void load(openedAt, next, []);
        },
        loadMore: () => void load(saved.at(-1)?.at ?? openedAt, category, saved),
        add
    };
}
