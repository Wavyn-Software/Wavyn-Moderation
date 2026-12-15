// src/components/Layout/PageHeader.tsx

import { House } from "lucide-react";
import { Link } from "react-router";
import type { ReactNode } from "react";

interface Props {
    title: string;
    subtitle?: string;
    actions?: ReactNode;
}

/** Cabecera de las páginas con enlace de vuelta al inicio. */
export default function PageHeader({ title, subtitle, actions }: Readonly<Props>) {
    return (
        <header className="page-header">
            <div className="page-header__main">
                <Link
                    to="/"
                    className="page-header__home"
                >
                    <House size={16} />
                    Inicio
                </Link>

                <div>
                    <h1 className="page-header__title">{title}</h1>

                    {subtitle && <p className="page-header__subtitle">{subtitle}</p>}
                </div>
            </div>

            {actions && <div className="page-header__actions">{actions}</div>}
        </header>
    );
}
