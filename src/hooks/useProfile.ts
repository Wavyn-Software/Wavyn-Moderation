// src/hooks/useProfile.ts

import { useEffect, useState } from "react";

import { ApiError, apiRequest } from "@/lib/api";
import type { Profile } from "@/shared/Profile";

/**
 * El perfil que envía el servidor con la página, actualizado al abrirla y al volver a ella (en otra pestaña se pueden
 * cambiar las cuentas o los canales). Pedirlo también alarga la sesión.
 */
export default function useProfile(initial: Profile) {
    const [profile, setProfile] = useState(initial);

    useEffect(() => {
        async function refresh() {
            if (document.hidden) return;

            try {
                setProfile(await apiRequest<Profile>("/api/me"));
            } catch (error) {
                // Sesión caducada o cerrada en otra pestaña: a la página de inicio de sesión.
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
