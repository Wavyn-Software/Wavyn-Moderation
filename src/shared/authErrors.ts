// src/shared/authErrors.ts

import { t } from "@wavyn/core/i18n";

/** Errores al iniciar sesión o vincular una cuenta: van en la dirección (`?error=`) y la página muestra el texto. */
export const AUTH_ERRORS = {
    get cancelled() {
        return t("moderation.authErrors.youCanceledTheSignIn");
    },
    get expired() {
        return t("moderation.authErrors.theSignInExpiredOrWasnt");
    },
    get permissions() {
        return t("moderation.authErrors.youDidntGrantAllThePermissions");
    },
    get no_channel() {
        return t("moderation.authErrors.thisGoogleAccountDoesntHaveA");
    },
    get already_linked() {
        return t("moderation.authErrors.youAlreadyHaveAnotherAccountFrom");
    },
    get provider() {
        return t("moderation.authErrors.thePlatformDidntRespondProperlyTry");
    },
    get not_configured() {
        return t("moderation.authErrors.thisPlatformIsNotAvailableRight");
    },
    get unexpected() {
        return t("moderation.authErrors.couldntCompleteTheSignInTry");
    }
} as const;

export type AuthErrorCode = keyof typeof AUTH_ERRORS;

/** Códigos con los que fallan las plataformas y Better Auth. */
const ALIASES: Record<string, AuthErrorCode> = {
    access_denied: "cancelled",
    state_mismatch: "expired",
    state_not_found: "expired",
    state_invalid: "expired",
    // La sesión se ha cerrado mientras se vinculaba la cuenta.
    unable_to_link_account: "expired",
    invalid_code: "provider",
    unable_to_get_user_info: "provider"
};

export function authErrorMessage(code: unknown): string {
    if (typeof code !== "string") return AUTH_ERRORS.unexpected;

    const known = Object.hasOwn(ALIASES, code) ? ALIASES[code] : code;

    return Object.hasOwn(AUTH_ERRORS, known) ? AUTH_ERRORS[known as AuthErrorCode] : AUTH_ERRORS.unexpected;
}
