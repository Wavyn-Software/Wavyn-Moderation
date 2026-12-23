// src/lib/profile.ts

import { ApiError, apiRequest } from "@wavyn/core/lib/api";
import type { Profile } from "@/shared/Profile";

/** El perfil, para cargar las páginas. Null si no hay ninguna cuenta conectada en la aplicación. */
export async function loadProfile(): Promise<Profile | null> {
    try {
        return await apiRequest<Profile>("/api/me");
    } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;

        throw error;
    }
}
