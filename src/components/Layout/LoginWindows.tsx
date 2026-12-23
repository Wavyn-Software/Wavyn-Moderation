// src/components/Layout/LoginWindows.tsx

import { useEffect } from "react";

/** Los enlaces de conectar una cuenta (`signInUrl`): /api/auth/<plataforma>/start. */
const LOGIN_PATH = /^\/api\/auth\/[a-z]+\/start$/;

/** Lo que envía la ventana del inicio de sesión al terminar (desktop/src/server/auth.rs). */
const LOGIN_MESSAGE = "wavyn-login";

const LOGIN_FEATURES = "popup,width=520,height=760";

/**
 * El inicio de sesión de las cuentas, en una ventana aparte: la aplicación la abre como suya (desktop/src/window.rs) y se
 * cierra sola al volver de la plataforma. Esta ventana pasa entonces a la página con el resultado (el aviso de la cuenta
 * conectada o el error), con el perfil ya actualizado.
 */
export default function LoginWindows() {
    useEffect(() => {
        function onClick(event: MouseEvent) {
            if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;

            const link = (event.target as Element | null)?.closest?.("a[href]");
            if (!(link instanceof HTMLAnchorElement)) return;

            const url = new URL(link.href, window.location.href);
            if (url.origin !== window.location.origin || !LOGIN_PATH.test(url.pathname)) return;

            event.preventDefault();

            // Si no deja abrirla, en esta misma ventana.
            if (!window.open(url.href, "wavyn-login", LOGIN_FEATURES)) window.location.assign(url.href);
        }

        function onMessage(event: MessageEvent) {
            if (event.origin !== window.location.origin) return;

            const data = event.data as { type?: unknown; target?: unknown } | null;
            if (data?.type !== LOGIN_MESSAGE || typeof data.target !== "string" || !data.target.startsWith("/")) return;

            window.location.assign(data.target);
        }

        document.addEventListener("click", onClick);
        window.addEventListener("message", onMessage);

        return () => {
            document.removeEventListener("click", onClick);
            window.removeEventListener("message", onMessage);
        };
    }, []);

    return null;
}
