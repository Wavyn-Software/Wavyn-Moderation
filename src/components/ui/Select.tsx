// src/components/ui/Select.tsx

import { Check, ChevronDown } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import useDropdownPosition from "@/hooks/useDropdownPosition";

interface Props<T extends string | number> {
    /** Qué se elige, para los lectores de pantalla. */
    label: string;
    value: T;
    options: { value: T; label: string }[];
    disabled?: boolean;
    onChange: (value: T) => void;
}

/** Un desplegable con el diseño de Wavyn. La lista va en `body`: no la corta el módulo en el que esté. */
export default function Select<T extends string | number>({ label, value, options, disabled, onChange }: Readonly<Props<T>>) {
    const [open, setOpen] = useState(false);

    const triggerRef = useRef<HTMLButtonElement>(null);
    const dropdownRef = useRef<HTMLDivElement>(null);

    const style = useDropdownPosition(open, triggerRef, dropdownRef);
    const visible = style !== null && style.visibility !== "hidden";
    const selected = options.find(option => option.value === value);

    if (open && disabled) setOpen(false);

    useEffect(() => {
        if (!open) return;

        const onPointerDown = ({ target }: PointerEvent) => {
            if (!triggerRef.current?.contains(target as Node) && !dropdownRef.current?.contains(target as Node)) setOpen(false);
        };
        // Al pulsar en el vídeo, la página no recibe la pulsación.
        const onBlur = () => setOpen(false);

        document.addEventListener("pointerdown", onPointerDown);
        window.addEventListener("blur", onBlur);

        return () => {
            document.removeEventListener("pointerdown", onPointerDown);
            window.removeEventListener("blur", onBlur);
        };
    }, [open]);

    // Oculta no puede tener el foco: se espera a que esté colocada.
    useEffect(() => {
        if (visible) dropdownRef.current?.querySelector<HTMLElement>("[aria-selected=true]")?.focus();
    }, [visible]);

    function close() {
        setOpen(false);
        triggerRef.current?.focus();
    }

    function onKeyDown(event: KeyboardEvent) {
        const items = [...(dropdownRef.current?.querySelectorAll<HTMLElement>("[role=option]") ?? [])];
        const index = items.indexOf(document.activeElement as HTMLElement);
        const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: items.length - 1 }[event.key];

        if (next !== undefined) items[Math.max(0, Math.min(next, items.length - 1))]?.focus();
        else if (event.key === "Escape" || event.key === "Tab") close();
        else return;

        event.preventDefault();
        event.stopPropagation();
    }

    return (
        <>
            <button
                ref={triggerRef}
                type="button"
                className="form-select-trigger"
                aria-label={`${label}: ${selected?.label ?? ""}`}
                aria-haspopup="listbox"
                aria-expanded={open}
                disabled={disabled}
                onClick={() => setOpen(current => !current)}
                onKeyDown={event => {
                    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;

                    event.preventDefault();
                    setOpen(true);
                }}
            >
                <span>{selected?.label}</span>
                <ChevronDown size={14} />
            </button>

            {open &&
                style &&
                createPortal(
                    <div
                        ref={dropdownRef}
                        className="form-select-dropdown"
                        style={style}
                        role="listbox"
                        tabIndex={-1}
                        aria-label={label}
                        onKeyDown={onKeyDown}
                    >
                        {options.map(option => (
                            <button
                                key={option.value}
                                type="button"
                                role="option"
                                aria-selected={option.value === value}
                                tabIndex={-1}
                                className="form-select-option"
                                onClick={() => {
                                    close();
                                    if (option.value !== value) onChange(option.value);
                                }}
                            >
                                <span>{option.label}</span>
                                {option.value === value && <Check size={14} />}
                            </button>
                        ))}
                    </div>,
                    document.body
                )}
        </>
    );
}
