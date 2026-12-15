// src/components/Panel/PanelSection.tsx

import type { ReactNode } from "react";

interface Props {
    title: string;
    description?: ReactNode;
    /** Controles a la derecha de la cabecera (switches, reset...). */
    actions?: ReactNode;
    /** Atenúa la sección, p. ej. cuando el elemento está oculto. */
    muted?: boolean;
    className?: string;
    children?: ReactNode;
}

export default function PanelSection({ title, description, actions, muted = false, className, children }: Readonly<Props>) {
    return (
        <section className={`panel-section ${muted ? "panel-section--muted" : ""} ${className ?? ""}`}>
            <header className="panel-section__header">
                <div className="panel-section__heading">
                    <h2>{title}</h2>

                    {description && <p>{description}</p>}
                </div>

                {actions && <div className="panel-section__actions">{actions}</div>}
            </header>

            {children && <div className="panel-section__body">{children}</div>}
        </section>
    );
}

/**
 * Subgrupo con título dentro de una sección.
 */
export function PanelGroup({ title, className, children }: Readonly<{ title: string; className?: string; children: ReactNode }>) {
    return (
        <div className={`panel-group ${className ?? ""}`}>
            <h3>{title}</h3>

            {children}
        </div>
    );
}
