// src/hooks/useAppNavigation.ts

import { useEffect } from "react";
import { useNavigate } from "react-router";

/** Las direcciones que sirve la aplicación de escritorio, fuera de estas páginas. */
const OUTSIDE = /^\/(api|install)(\/|$)/;

/**
 * La barra de la ventana, la bandeja y el aviso de una versión nueva piden ir a otra página con este evento
 * (desktop/src/window.rs). Sin atenderlo la cargaría entera, y se cortaría el directo que se está viendo.
 */
export default function useAppNavigation() {
    const navigate = useNavigate();

    useEffect(() => {
        function onNavigate(event: Event) {
            const url = new URL((event as CustomEvent<string>).detail, window.location.href);

            if (url.origin !== window.location.origin || OUTSIDE.test(url.pathname)) return;

            event.preventDefault();
            void navigate(url.pathname + url.search + url.hash);
        }

        window.addEventListener("wavyn:navigate", onNavigate);

        return () => window.removeEventListener("wavyn:navigate", onNavigate);
    }, [navigate]);
}
