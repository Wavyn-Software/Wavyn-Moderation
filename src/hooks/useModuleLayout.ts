// src/hooks/useModuleLayout.ts

import { useEffect, useState, useSyncExternalStore } from "react";

import { DEFAULT_LAYOUTS, type LayoutNode, type LayoutSize, parseLayouts } from "@/components/Moderation/moduleLayout";

const STORAGE_KEY = "wavyn:moderation-layout";
const WIDE = "(min-width: 900px)";

function subscribe(onChange: () => void) {
    const query = window.matchMedia(WIDE);

    query.addEventListener("change", onChange);

    return () => query.removeEventListener("change", onChange);
}

/**
 * Qué módulos hay, su sitio y su tamaño en este navegador: un diseño para ventanas anchas y otro para estrechas. Son los
 * mismos para todos los canales.
 */
export default function useModuleLayout() {
    const [layouts, setLayouts] = useState(DEFAULT_LAYOUTS);
    const wide = useSyncExternalStore(
        subscribe,
        () => window.matchMedia(WIDE).matches,
        () => true
    );
    const size: LayoutSize = wide ? "wide" : "narrow";

    const layout = layouts[size];
    const original = DEFAULT_LAYOUTS[size];

    useEffect(() => {
        try {
            setLayouts(parseLayouts(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null")));
        } catch {
            // Sin almacenamiento o con un valor que no vale: el original.
        }
    }, []);

    function save(changed: LayoutNode) {
        const next = { ...layouts, [size]: changed };

        setLayouts(next);

        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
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
