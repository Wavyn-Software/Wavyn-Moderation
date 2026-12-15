// src/components/Panel/HeaderToggle.tsx

import { Eye, EyeOff, type LucideIcon } from "lucide-react";

interface Props {
    active: boolean;
    onToggle: () => void;
    activeLabel?: string;
    inactiveLabel?: string;
    activeIcon?: LucideIcon;
    inactiveIcon?: LucideIcon;
    title?: string;
}

/**
 * Botón de la cabecera que alterna un estado (por defecto, la
 * visibilidad del overlay).
 */
export default function HeaderToggle({
    active,
    onToggle,
    activeLabel = "Overlay visible",
    inactiveLabel = "Overlay oculto",
    activeIcon: ActiveIcon = Eye,
    inactiveIcon: InactiveIcon = EyeOff,
    title
}: Readonly<Props>) {
    const Icon = active ? ActiveIcon : InactiveIcon;

    return (
        <button
            type="button"
            className={`panel-toggle ${active ? "panel-toggle--active" : ""}`}
            aria-pressed={active}
            title={title ?? (active ? "Ocultar overlay" : "Mostrar overlay")}
            onClick={onToggle}
        >
            <Icon size={15} />

            <span>{active ? activeLabel : inactiveLabel}</span>
        </button>
    );
}
