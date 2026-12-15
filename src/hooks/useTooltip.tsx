// src/hooks/useTooltip.tsx

import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface TooltipState {
    text: string;
    left: number;
    top: number;
}

const MARGIN = 8;

/**
 * Tooltip renderizado en un portal y ajustado a los bordes de la ventana.
 */
export default function useTooltip() {
    const [tooltip, setTooltip] = useState<TooltipState | null>(null);

    const tooltipRef = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        if (!tooltip || !tooltipRef.current) return;

        const rect = tooltipRef.current.getBoundingClientRect();

        let left = tooltip.left;

        if (rect.left < MARGIN) {
            left += MARGIN - rect.left;
        } else if (rect.right > window.innerWidth - MARGIN) {
            left -= rect.right - (window.innerWidth - MARGIN);
        }

        if (left !== tooltip.left) {
            setTooltip(current => (current ? { ...current, left } : null));
        }
    }, [tooltip]);

    function show(element: HTMLElement, text: string) {
        const rect = element.getBoundingClientRect();

        setTooltip({ text, left: rect.left + rect.width / 2, top: rect.top - MARGIN });
    }

    function hide() {
        setTooltip(null);
    }

    /** Props para el elemento que muestra el tooltip. */
    function anchor(text: string) {
        return {
            "aria-label": text,
            onMouseEnter: (event: React.MouseEvent<HTMLElement>) => show(event.currentTarget, text),
            onFocus: (event: React.FocusEvent<HTMLElement>) => show(event.currentTarget, text),
            onMouseLeave: hide,
            onBlur: hide
        };
    }

    const portal =
        tooltip && typeof document !== "undefined"
            ? createPortal(
                  <div
                      ref={tooltipRef}
                      className="tooltip-portal"
                      style={{ left: tooltip.left, top: tooltip.top }}
                  >
                      {tooltip.text}
                  </div>,
                  document.body
              )
            : null;

    return { anchor, hide, portal };
}
