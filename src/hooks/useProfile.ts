// src/hooks/useProfile.ts

import { useEffect, useState } from "react";

import { ApiError, apiRequest } from "@wavyn/core/lib/api";
import type { Profile } from "@/shared/Profile";

/**
 * El perfil con el que se carga la página, actualizado al abrirla y al volver a ella (en otra ventana se pueden
 * cambiar las cuentas o los canales).
 */
export default function useProfile(initial: Profile) {
    const [profile, setProfile] = useState(initial);

    useEffect(() => {
        async function refresh() {
            if (document.hidden) return;

            try {
                setProfile(await apiRequest<Profile>("/api/me"));
            } catch (error) {
                // Sin cuentas conectadas (se han desconectado en otra ventana): a la página de conectar una.
                if (error instanceof ApiError && error.status === 401) window.location.assign("/");
                else console.warn("[Perfil] No se pudo actualizar:", error);
            }
        }

        void refresh();
        document.addEventListener("visibilitychange", refresh);

        return () => document.removeEventListener("visibilitychange", refresh);
    }, []);

    return [profile, setProfile] as const;
}
