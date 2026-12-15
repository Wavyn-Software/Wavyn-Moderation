// src/components/ui/Skeleton.tsx

import type { CSSProperties } from "react";

interface SkeletonProps {
    width?: CSSProperties["width"];
    height?: CSSProperties["height"];
    className?: string;
}

/**
 * Bloque de carga con la forma del contenido que va a aparecer.
 *
 * Se usa cuando la forma del contenido es conocida (listas, tarjetas,
 * secciones); para esperas sin forma definida se usa `Loading`.
 */
export default function Skeleton({ width, height, className }: Readonly<SkeletonProps>) {
    return (
        <span
            className={`skeleton ${className ?? ""}`}
            style={{ width, height }}
            aria-hidden="true"
        />
    );
}

interface SkeletonListProps {
    count?: number;
    /** Altura de cada elemento. */
    height?: CSSProperties["height"];
    className?: string;
}

/**
 * Lista de bloques de carga (p. ej. tarjetas de alertas o archivos).
 */
export function SkeletonList({ count = 3, height = 56, className }: Readonly<SkeletonListProps>) {
    return (
        <div
            className={`skeleton-list ${className ?? ""}`}
            role="status"
            aria-label="Cargando"
        >
            {Array.from({ length: count }, (_, index) => (
                <Skeleton
                    key={index}
                    height={height}
                />
            ))}
        </div>
    );
}

/**
 * Secciones de panel vacías mientras se carga la configuración.
 */
export function PanelSkeleton({ sections = 3 }: Readonly<{ sections?: number }>) {
    return (
        <div
            className="panel-skeleton"
            role="status"
            aria-label="Cargando configuración"
        >
            {Array.from({ length: sections }, (_, index) => (
                <section
                    key={index}
                    className="panel-section"
                >
                    <header className="panel-section__header">
                        <Skeleton
                            width={140}
                            height={14}
                        />
                    </header>

                    <div className="panel-section__body">
                        <Skeleton height={60} />
                        <Skeleton
                            width="60%"
                            height={60}
                        />
                    </div>
                </section>
            ))}
        </div>
    );
}
