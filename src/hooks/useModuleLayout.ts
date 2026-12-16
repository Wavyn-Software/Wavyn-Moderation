// src/hooks/useModuleLayout.ts

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { type LayoutNode, type LayoutSize, type ModuleId, parseLayouts } from "@/components/Moderation/moduleLayout";

const STORAGE_KEY = "wavyn:moderation-layout";
const WIDE = "(min-width: 900px)";

function subscribe(onChange: () => void) {
    const query = window.matchMedia(WIDE);

    query.addEventListener("change", onChange);

    return () => query.removeEventListener("change", onChange);
}

/**
 * Qué módulos hay, su sitio y su tamaño en este navegador: un diseño para ventanas anchas y otro para estrechas. Son los
 * mismos para todos los canales, menos para los que no pueden tener algún módulo, que guardan los suyos aparte.
 *
 * @param unavailable Los módulos que el canal no puede tener. No debe cambiar entre renders.
 */
export default function useModuleLayout(unavailable: ModuleId[]) {
    const originals = useMemo(() => parseLayouts(null, unavailable), [unavailable]);
    const key = [STORAGE_KEY, ...unavailable].join("-");

    const [layouts, setLayouts] = useState(originals);
    const wide = useSyncExternalStore(
        subscribe,
        () => window.matchMedia(WIDE).matches,
        () => true
    );
    const size: LayoutSize = wide ? "wide" : "narrow";

    const layout = layouts[size];
    const original = originals[size];

    useEffect(() => {
        try {
            const saved = localStorage.getItem(key) ?? localStorage.getItem(STORAGE_KEY);

            setLayouts(parseLayouts(JSON.parse(saved ?? "null"), unavailable));
        } catch {
            // Sin almacenamiento o con un valor que no vale: el original.
        }
    }, [key, unavailable]);

    function save(changed: LayoutNode) {
        const next = { ...layouts, [size]: changed };

        setLayouts(next);

        try {
            localStorage.setItem(key, JSON.stringify(next));
        } catch {
            // Sin almacenamiento: vale hasta cerrar la página.
        }
    }

    return {
        layout,
        save,
        changed: JSON.stringify(layout) !== JSON.stringify(original),
        reset: () => save(original)
    };
}
