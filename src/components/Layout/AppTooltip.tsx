// src/components/Layout/AppTooltip.tsx

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** Atributo donde se guarda el texto: se quita el `title` para que el navegador no muestre su tooltip nativo. */
const TOOLTIP_ATTRIBUTE = "data-app-tooltip";

const SHOW_DELAY_MS = 350;
const MARGIN = 8;
const GAP = 8;

interface TooltipState {
    text: string;
    anchor: DOMRect;
}

interface Position {
    left: number;
    top: number;
    /** Debajo del elemento si no cabe encima. */
    below: boolean;
    /** Desplazamiento de la flecha respecto al centro, cuando el tooltip se ajusta a los bordes de la ventana. */
    arrowOffset: number;
}

/**
 * Pasa el `title` de un elemento a `data-app-tooltip` (sin tooltip nativo) y devuelve el elemento con tooltip más cercano.
 * React vuelve a poner el `title` si cambia su valor: se convierte de nuevo al pasar por encima.
 */
function tooltipTarget(target: EventTarget | null): HTMLElement | null {
    if (!(target instanceof Element)) return null;

    const element = target.closest<HTMLElement>(`[title], [${TOOLTIP_ATTRIBUTE}]`);

    if (!element || element.closest(".overlay-root")) return null;

    const title = element.getAttribute("title");

    if (title !== null) {
        element.removeAttribute("title");

        if (title.trim()) {
            element.setAttribute(TOOLTIP_ATTRIBUTE, title);

            // Sin title, un botón solo con icono se quedaría sin nombre accesible.
            if (!element.hasAttribute("aria-label") && !element.textContent?.trim()) {
                element.setAttribute("aria-label", title);
            }
        } else {
            element.removeAttribute(TOOLTIP_ATTRIBUTE);
        }
    }

    return element.getAttribute(TOOLTIP_ATTRIBUTE)?.trim() ? element : null;
}

/**
 * Tooltip de toda la aplicación: sustituye a los `title` nativos (con ratón y con teclado). Distinto del tooltip del
 * Multi-Chat (useTooltip): oscuro, con borde, flecha y varias líneas. En los overlays no se muestra.
 */
export default function AppTooltip() {
    const [tooltip, setTooltip] = useState<TooltipState | null>(null);
    const [position, setPosition] = useState<Position | null>(null);

    const tooltipRef = useRef<HTMLDivElement>(null);
    const currentRef = useRef<HTMLElement | null>(null);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        const clearTimer = () => {
            if (timerRef.current) clearTimeout(timerRef.current);
            timerRef.current = null;
        };

        const hide = () => {
            clearTimer();
            currentRef.current = null;
            setTooltip(null);
        };

        const show = (element: HTMLElement, delay: number) => {
            if (currentRef.current === element) return;

            clearTimer();
            currentRef.current = element;
            setTooltip(null);

            timerRef.current = setTimeout(() => {
                const text = element.getAttribute(TOOLTIP_ATTRIBUTE)?.trim();

                if (!text || !element.isConnected || currentRef.current !== element) return;

                setTooltip({ text, anchor: element.getBoundingClientRect() });
            }, delay);
        };

        const onPointerOver = (event: PointerEvent) => {
            // Con un botón pulsado se está arrastrando algo.
            if (event.pointerType === "touch" || event.buttons !== 0) return;

            const element = tooltipTarget(event.target);

            if (element) show(element, SHOW_DELAY_MS);
            else if (currentRef.current) hide();
        };

        const onPointerOut = (event: PointerEvent) => {
            const current = currentRef.current;

            // Sigue dentro del mismo elemento (de un hijo a otro).
            if (current && event.relatedTarget instanceof Node && current.contains(event.relatedTarget)) return;

            if (current && event.target instanceof Node && current.contains(event.target)) hide();
        };

        // Con teclado: al enfocar un elemento con tooltip, sin espera.
        const onFocusIn = (event: FocusEvent) => {
            const element = tooltipTarget(event.target);

            if (element && element === event.target && (event.target as HTMLElement).matches(":focus-visible")) show(element, 0);
        };

        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") hide();
        };

        document.addEventListener("pointerover", onPointerOver, true);
        document.addEventListener("pointerout", onPointerOut, true);
        document.addEventListener("pointerdown", hide, true);
        document.addEventListener("focusin", onFocusIn, true);
        document.addEventListener("focusout", hide, true);
        document.addEventListener("keydown", onKeyDown, true);
        window.addEventListener("scroll", hide, true);
        window.addEventListener("resize", hide);
        window.addEventListener("blur", hide);

        return () => {
            clearTimer();
            document.removeEventListener("pointerover", onPointerOver, true);
            document.removeEventListener("pointerout", onPointerOut, true);
            document.removeEventListener("pointerdown", hide, true);
            document.removeEventListener("focusin", onFocusIn, true);
            document.removeEventListener("focusout", hide, true);
            document.removeEventListener("keydown", onKeyDown, true);
            window.removeEventListener("scroll", hide, true);
            window.removeEventListener("resize", hide);
            window.removeEventListener("blur", hide);
        };
    }, []);

    // Posición: centrado encima del elemento; debajo si no cabe; ajustado a los bordes de la ventana.
    useLayoutEffect(() => {
        const element = tooltipRef.current;

        if (!tooltip || !element) {
            setPosition(null);
            return;
        }

        // Ajustado al contenido: si el texto salta de línea, la caja se queda con el ancho máximo aunque la línea más
        // larga ocupe menos. Se mide la línea más ancha y la caja se ajusta a ella.
        element.style.width = "";

        const range = document.createRange();
        range.selectNodeContents(element);

        const lines = [...range.getClientRects()];

        if (lines.length > 1) {
            const contentWidth = Math.max(...lines.map(line => line.right)) - Math.min(...lines.map(line => line.left));
            const style = getComputedStyle(element);
            const horizontal =
                Number.parseFloat(style.paddingLeft) +
                Number.parseFloat(style.paddingRight) +
                Number.parseFloat(style.borderLeftWidth) +
                Number.parseFloat(style.borderRightWidth);

            element.style.width = `${Math.ceil(contentWidth + horizontal)}px`;
        }

        const { width, height } = element.getBoundingClientRect();
        const { anchor } = tooltip;

        const center = anchor.left + anchor.width / 2;
        const left = Math.min(Math.max(center - width / 2, MARGIN), window.innerWidth - width - MARGIN);

        const below = anchor.top - GAP - height < MARGIN;
        const top = below ? anchor.bottom + GAP : anchor.top - GAP - height;

        setPosition({ left, top, below, arrowOffset: center - (left + width / 2) });
    }, [tooltip]);

    if (!tooltip || typeof document === "undefined") return null;

    return createPortal(
        <div
            ref={tooltipRef}
            role="tooltip"
            className={`app-tooltip ${position ? "app-tooltip--visible" : ""} ${position?.below ? "app-tooltip--below" : ""}`}
            style={
                {
                    left: position?.left ?? 0,
                    top: position?.top ?? 0,
                    "--app-tooltip-arrow": `${position?.arrowOffset ?? 0}px`
                } as React.CSSProperties
            }
        >
            {tooltip.text}
        </div>,
        document.body
    );
}
