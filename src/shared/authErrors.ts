// src/shared/authErrors.ts

/** Errores al iniciar sesión o vincular una cuenta: van en la dirección (`?error=`) y la página muestra el texto. */
export const AUTH_ERRORS = {
    cancelled: "Has cancelado el inicio de sesión.",
    expired: "El inicio de sesión ha caducado o no se inició en este navegador. Inténtalo de nuevo.",
    permissions: "No has concedido todos los permisos que necesita Wavyn. Inténtalo de nuevo y acéptalos todos.",
    no_channel: "Esta cuenta de Google no tiene un canal de YouTube.",
    already_linked: "Ya tienes otra cuenta de esta plataforma vinculada. Desvincúlala antes de añadir una distinta.",
    provider: "La plataforma no ha respondido bien. Inténtalo de nuevo en unos minutos.",
    not_configured: "Esta plataforma no está disponible en este momento.",
    unexpected: "No se pudo completar el inicio de sesión. Inténtalo de nuevo en unos minutos."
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
