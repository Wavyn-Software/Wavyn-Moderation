import { type CSSProperties, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

type Placement = "below" | "above";

interface Options {
    /** Separación entre el trigger y el dropdown. */
    gap?: number;

    /** Margen mínimo respecto a los bordes de la ventana. */
    margin?: number;
}

/**
 * Posiciona un dropdown renderizado en portal (position: fixed) respecto a su trigger.
 *
 * - Se abre por debajo si cabe; si no, por encima (o en el lado con más espacio).
 * - Nunca se sale de la ventana: se limita su altura al espacio disponible.
 * - Al abrirse por encima se ancla con `bottom`, así sigue pegado al trigger
 *   aunque su contenido cambie de altura (p. ej. al filtrar).
 */
export default function useDropdownPosition(
    open: boolean,
    triggerRef: RefObject<HTMLElement | null>,
    dropdownRef: RefObject<HTMLElement | null>,
    { gap = 6, margin = 12 }: Options = {}
): CSSProperties | null {
    const [style, setStyle] = useState<CSSProperties | null>(null);

    const placementRef = useRef<Placement | null>(null);

    const updatePosition = useCallback(() => {
        const trigger = triggerRef.current;

        if (!trigger) {
            return;
        }

        const rect = trigger.getBoundingClientRect();
        const viewportWidth = window.innerWidth;
        const viewportHeight = window.innerHeight;

        const spaceBelow = viewportHeight - rect.bottom - gap - margin;
        const spaceAbove = rect.top - gap - margin;

        // Como mínimo, el ancho del trigger; si las opciones son más largas, el que necesiten.
        const maxWidth = viewportWidth - margin * 2;
        const minWidth = Math.min(rect.width, maxWidth);
        const width = Math.max(minWidth, dropdownRef.current?.offsetWidth ?? 0);
        const left = Math.max(margin, Math.min(rect.left, viewportWidth - width - margin));

        /*
         * La colocación se decide una sola vez por apertura, con la altura
         * natural del dropdown, para que no cambie de lado mientras se usa.
         */
        if (!placementRef.current) {
            const dropdown = dropdownRef.current;

            if (!dropdown) {
                // Primer render: oculto y sin límite de altura para poder medirlo.
                setStyle({ top: rect.bottom + gap, left: margin, minWidth, maxWidth, visibility: "hidden" });
                return;
            }

            placementRef.current = dropdown.offsetHeight <= spaceBelow || spaceBelow >= spaceAbove ? "below" : "above";
        }

        const below = placementRef.current === "below";

        setStyle({
            left,
            minWidth,
            maxWidth,
            maxHeight: Math.max(0, below ? spaceBelow : spaceAbove),
            ...(below ? { top: rect.bottom + gap } : { bottom: viewportHeight - rect.top + gap })
        });
    }, [triggerRef, dropdownRef, gap, margin]);

    /*
     * Al abrir se calcula la posición inicial; al cerrar se reinicia todo.
     */
    useLayoutEffect(() => {
        if (!open) {
            placementRef.current = null;
            setStyle(null);
            return;
        }

        updatePosition();
    }, [open, updatePosition]);

    /*
     * Una vez montado (oculto), se mide y se coloca antes del primer pintado.
     */
    useLayoutEffect(() => {
        if (open && style?.visibility === "hidden") {
            updatePosition();
        }
    }, [open, style, updatePosition]);

    /*
     * Mantiene el dropdown pegado al trigger durante scroll y resize.
     */
    useEffect(() => {
        if (!open) {
            return;
        }

        window.addEventListener("resize", updatePosition);
        window.addEventListener("scroll", updatePosition, true);

        return () => {
            window.removeEventListener("resize", updatePosition);
            window.removeEventListener("scroll", updatePosition, true);
        };
    }, [open, updatePosition]);

    return style;
}
