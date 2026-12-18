// src/components/ui/ConfirmButton.tsx

import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface Props {
    /** La pregunta del tooltip. */
    message: ReactNode;
    /** Texto del botón que confirma. */
    confirmText?: string;
    onConfirm: () => void;
    className?: string;
    title?: string;
    disabled?: boolean;
    children: ReactNode;
}

const GAP = 8;
const MARGIN = 8;

/**
 * Un botón que, en lugar del `confirm` del navegador, pide la confirmación en un tooltip pegado a él (encima si cabe;
 * si no, debajo). Se cierra al pulsar fuera, con Escape o al cancelar.
 */
export default function ConfirmButton({
    message,
    confirmText = "Borrar",
    onConfirm,
    className,
    title,
    disabled = false,
    children
}: Readonly<Props>) {
    const [open, setOpen] = useState(false);
    const [position, setPosition] = useState<{ top: number; left: number; below: boolean } | null>(null);

    const buttonRef = useRef<HTMLButtonElement>(null);
    const popoverRef = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        if (!open) {
            setPosition(null);
            return;
        }

        const place = () => {
            const button = buttonRef.current;
            const popover = popoverRef.current;

            if (!button || !popover) return;

            const rect = button.getBoundingClientRect();
            const width = popover.offsetWidth;
            const height = popover.offsetHeight;
            const below = rect.top - GAP - height < MARGIN;
            const left = Math.min(Math.max(MARGIN, rect.left + rect.width / 2 - width / 2), window.innerWidth - width - MARGIN);

            setPosition({ top: below ? rect.bottom + GAP : rect.top - GAP - height, left, below });
        };

        place();

        window.addEventListener("resize", place);
        window.addEventListener("scroll", place, true);

        return () => {
            window.removeEventListener("resize", place);
            window.removeEventListener("scroll", place, true);
        };
    }, [open]);

    useEffect(() => {
        if (!open) return;

        const handlePointerDown = (event: PointerEvent) => {
            const target = event.target as Node;

            if (buttonRef.current?.contains(target) || popoverRef.current?.contains(target)) return;

            setOpen(false);
        };

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") setOpen(false);
        };

        document.addEventListener("pointerdown", handlePointerDown);
        document.addEventListener("keydown", handleKeyDown);

        return () => {
            document.removeEventListener("pointerdown", handlePointerDown);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [open]);

    useEffect(() => {
        if (disabled) setOpen(false);
    }, [disabled]);

    return (
        <>
            <button
                ref={buttonRef}
                type="button"
                className={className}
                title={title}
                aria-label={title}
                aria-expanded={open}
                disabled={disabled}
                onClick={() => setOpen(current => !current)}
            >
                {children}
            </button>

            {open &&
                typeof document !== "undefined" &&
                createPortal(
                    <div
                        ref={popoverRef}
                        role="alertdialog"
                        className={`confirm-tooltip${position?.below ? " confirm-tooltip--below" : ""}${position ? " confirm-tooltip--visible" : ""}`}
                        style={position ? { top: position.top, left: position.left } : { top: 0, left: 0 }}
                    >
                        <p className="confirm-tooltip__message">{message}</p>

                        <div className="confirm-tooltip__actions">
                            <button
                                type="button"
                                className="confirm-tooltip__button"
                                onClick={() => setOpen(false)}
                            >
                                Cancelar
                            </button>

                            <button
                                type="button"
                                className="confirm-tooltip__button confirm-tooltip__button--danger"
                                // biome-ignore lint/a11y/noAutofocus: el foco va a la acción del tooltip recién abierto
                                autoFocus
                                onClick={() => {
                                    setOpen(false);
                                    onConfirm();
                                }}
                            >
                                {confirmText}
                            </button>
                        </div>
                    </div>,
                    document.body
                )}
        </>
    );
}
