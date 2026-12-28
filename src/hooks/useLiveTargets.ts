// src/hooks/useLiveTargets.ts

import { useEffect, useState } from "react";

import { apiRequest } from "@wavyn/core/lib/api";
import { t } from "@wavyn/core/i18n";
import type { LiveResponse, LiveTarget } from "@/shared/Live";

const REFRESH_MS = 60_000;

/** Los canales que modera la cuenta y están en directo. Se actualizan cada minuto mientras se ve la página. */
export default function useLiveTargets() {
    /** Undefined hasta que llega la primera respuesta. */
    const [targets, setTargets] = useState<LiveTarget[] | undefined>();
    const [errors, setErrors] = useState<string[]>([]);

    useEffect(() => {
        let closed = false;
        let updatedAt = 0;

        async function refresh() {
            // Al volver a la página, solo si ya toca.
            if (document.hidden || Date.now() - updatedAt < REFRESH_MS - 1000) return;

            updatedAt = Date.now();

            try {
                const result = await apiRequest<LiveResponse>("/api/live");
                if (closed) return;

                setTargets(result.targets);
                setErrors(result.errors);
            } catch (error) {
                console.warn("[Directos] No se pudieron cargar:", error);
                if (closed) return;

                setTargets(current => current ?? []);
                setErrors([t("moderation.liveTargets.couldntLoadTheStreamsTryingAgain")]);
            }
        }

        void refresh();

        const timer = setInterval(() => void refresh(), REFRESH_MS);
        document.addEventListener("visibilitychange", refresh);

        return () => {
            closed = true;
            clearInterval(timer);
            document.removeEventListener("visibilitychange", refresh);
        };
    }, []);

    return { targets, errors };
}
