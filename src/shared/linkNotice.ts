// src/shared/linkNotice.ts

import { t } from "@wavyn/core/i18n";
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
    const label = isProvider(provider) ? PROVIDER_LABELS[provider] : null;

    if (error)
        return {
            type: "error",
            title: label ? t("moderation.link.failedWith", { provider: label }) : t("moderation.link.failed"),
            message: authErrorMessage(error)
        };
    if (!query.has("linked")) return null;

    return {
        type: "success",
        title: label ? t("moderation.link.linked", { provider: label }) : t("moderation.link.linkedAccount"),
        message: t("moderation.linkNotice.youCanNowSignInWith")
    };
}
