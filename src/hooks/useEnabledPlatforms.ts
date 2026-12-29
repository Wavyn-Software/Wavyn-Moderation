// src/hooks/useEnabledPlatforms.ts

import { useEffect, useState } from "react";

import { Platform } from "@wavyn/core/shared/Platform";

export type EnabledPlatforms = Record<Platform, boolean>;

const STORAGE_KEY = "wavyn:platforms";

const NONE: EnabledPlatforms = { [Platform.Twitch]: false, [Platform.Kick]: false, [Platform.YouTube]: false };

/** Qué chats se leen en este navegador. Hasta cargar lo guardado, ninguno (para no conectarse y desconectarse). */
export default function useEnabledPlatforms() {
    const [enabled, setEnabled] = useState(NONE);

    useEffect(() => {
        let saved: Partial<EnabledPlatforms> = {};

        try {
            saved = (JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") ?? {}) as Partial<EnabledPlatforms>;
        } catch {
            // Sin almacenamiento o con un valor que no vale: todas activas.
        }

        setEnabled({ twitch: saved.twitch !== false, kick: saved.kick !== false, youtube: saved.youtube !== false });
    }, []);

    function change(platform: Platform, value: boolean) {
        const next = { ...enabled, [platform]: value };

        setEnabled(next);

        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {
            // Sin almacenamiento: vale hasta cerrar la página.
        }
    }

    return [enabled, change] as const;
}
