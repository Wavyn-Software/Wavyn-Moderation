import { useEffect, useRef, useState } from "react";

import { createPortal } from "react-dom";

import { Check, ChevronDown, type LucideIcon } from "lucide-react";

import useDropdownPosition from "@/hooks/useDropdownPosition";

interface SelectProps {
    value: string;
    options: {
        value: string;
        label: string;
        tag?: string;
        description?: string;
        /** Icono delante de la etiqueta (p. ej. el tipo de alerta). */
        icon?: LucideIcon;
        /** Color del icono (p. ej. el del tipo de evento). */
        iconColor?: string;
    }[];
    disabled?: boolean;
    onChange(value: string): void;
}

export default function Select({ value, options, disabled = false, onChange }: Readonly<SelectProps>) {
    const [open, setOpen] = useState(false);

    const containerRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const dropdownRef = useRef<HTMLDivElement>(null);

    const dropdownStyle = useDropdownPosition(open, triggerRef, dropdownRef);

    const selectedOption = options.find(option => option.value === value);

    /*
     * Cierra al pulsar fuera tanto del selector
     * como del dropdown que está en document.body.
     */
    useEffect(() => {
        if (!open) {
            return;
        }

        function handlePointerDown(event: PointerEvent) {
            const target = event.target as Node;

            if (containerRef.current?.contains(target) || dropdownRef.current?.contains(target)) {
                return;
            }

            setOpen(false);
        }

        document.addEventListener("pointerdown", handlePointerDown);

        return () => {
            document.removeEventListener("pointerdown", handlePointerDown);
        };
    }, [open]);

    /*
     * Si el componente se deshabilita mientras está abierto,
     * cerramos el dropdown.
     */
    useEffect(() => {
        if (disabled && open) {
            setOpen(false);
        }
    }, [disabled, open]);

    function selectOption(optionValue: string) {
        onChange(optionValue);
        setOpen(false);
    }

    const dropdown =
        open && dropdownStyle && typeof document !== "undefined"
            ? createPortal(
                  <div
                      ref={dropdownRef}
                      className="form-select-dropdown"
                      style={dropdownStyle}
                  >
                      <div
                          className="form-select-options"
                          role="listbox"
                      >
                          {options.map(option => {
                              const selected = option.value === value;

                              return (
                                  <button
                                      key={option.value}
                                      type="button"
                                      role="option"
                                      aria-selected={selected}
                                      className={`form-select-option ${selected ? "form-select-option--selected" : ""}`}
                                      onClick={() => selectOption(option.value)}
                                  >
                                      <span className="form-select-option-content">
                                          <span className="form-select-option-header">
                                              {option.icon && (
                                                  <option.icon
                                                      size={14}
                                                      className="form-select-option-icon"
                                                      style={option.iconColor ? { color: option.iconColor } : undefined}
                                                  />
                                              )}

                                              <span className="form-select-option-label">{option.label}</span>

                                              {option.tag && <small className="form-select-option-tag">{option.tag}</small>}
                                          </span>

                                          {option.description && (
                                              <span className="form-select-option-description">{option.description}</span>
                                          )}
                                      </span>

                                      {selected && <Check size={14} />}
                                  </button>
                              );
                          })}
                      </div>
                  </div>,
                  document.body
              )
            : null;

    return (
        <>
            <div
                ref={containerRef}
                className={`form-select ${open ? "form-select--open" : ""} ${disabled ? "form-select--disabled" : ""}`}
            >
                <button
                    ref={triggerRef}
                    type="button"
                    className="form-select-trigger"
                    aria-haspopup="listbox"
                    aria-expanded={open}
                    disabled={disabled}
                    onClick={() => setOpen(current => !current)}
                >
                    <span className="form-select-value">
                        {selectedOption?.icon && (
                            <selectedOption.icon
                                size={14}
                                className="form-select-option-icon"
                                style={selectedOption.iconColor ? { color: selectedOption.iconColor } : undefined}
                            />
                        )}

                        <span>{selectedOption?.label ?? "Selecciona una opción..."}</span>

                        {selectedOption?.tag && <small>{selectedOption.tag}</small>}
                    </span>

                    <ChevronDown
                        size={15}
                        className="form-select-chevron"
                    />
                </button>
            </div>

            {dropdown}
        </>
    );
}
