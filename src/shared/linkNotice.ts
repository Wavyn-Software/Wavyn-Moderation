// src/shared/linkNotice.ts

import { authErrorMessage } from "@/shared/authErrors";
import { isProvider, PROVIDER_LABELS } from "@/shared/Profile";

/** Resultado de iniciar sesión o vincular una cuenta, para avisar al volver de la plataforma. */
export interface LinkNotice {
    type: "success" | "error";
    title: string;
    message: string;
}

/** `?provider=&error=` o `?provider=&linked=`, con los que vuelve /api/auth/callback/:provider. */
export function getLinkNotice(query: URLSearchParams): LinkNotice | null {
    const provider = query.get("provider");
    const error = query.get("error");
    const label = isProvider(provider) ? PROVIDER_LABELS[provider] : "la cuenta";

    if (error) return { type: "error", title: `No se pudo conectar ${label}`, message: authErrorMessage(error) };
    if (!query.has("linked")) return null;

    return { type: "success", title: `${label} vinculado`, message: "Ya puedes entrar también con esta cuenta." };
}
