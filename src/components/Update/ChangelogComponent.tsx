// src/components/Update/ChangelogComponent.tsx

import { CalendarDays, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, type LucideIcon, PackageOpen } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import Skeleton, { SkeletonList } from "@/components/ui/Skeleton";
import ChangelogDataComponent from "@/components/Update/ChangelogDataComponent";

// Ancho por defecto de .changelog-tab (se mide el real) y gap de .changelog-tabs.
const TAB_WIDTH = 88;
const TAB_GAP = 4;

interface ChangelogData {
    version: string;
    type: "major" | "minor" | "patch";
    description: string;
    date: string;
}

/**
 * Agrupa:
 * 0.13.0 -> 0.13
 * 0.13.1 -> 0.13
 * 0.13.2 -> 0.13
 *
 * De esta forma cada tab representa una serie completa.
 */
function getVersionGroup(version: string) {
    const parts = version.replace(/^v/, "").split(".");

    if (parts.length >= 2) {
        return `${parts[0]}.${parts[1]}`;
    }

    return version.replace(/^v/, "");
}

function getVersionType(type: ChangelogData["type"]) {
    switch (type) {
        case "major":
            return "Major";

        case "minor":
            return "Minor";

        case "patch":
            return "Patch";
    }
}

interface PageButtonProps {
    icon: LucideIcon;
    label: string;
    disabled: boolean;
    onClick: () => void;
}

function PageButton({ icon: Icon, label, disabled, onClick }: Readonly<PageButtonProps>) {
    return (
        <button
            type="button"
            className="changelog-page-button"
            aria-label={label}
            title={label}
            disabled={disabled}
            onClick={onClick}
        >
            <Icon size={15} />
        </button>
    );
}

export default function ChangelogComponent() {
    const [isLoading, setIsLoading] = useState(true);
    const [changelogData, setChangelogData] = useState<ChangelogData[]>([]);

    const [currentPage, setCurrentPage] = useState(0);
    const [versionsPerPage, setVersionsPerPage] = useState(8);

    const tabsRef = useRef<HTMLDivElement>(null);

    /*
     * Solo se muestran las versiones que caben en la barra de pestañas;
     * el resto se alcanza con la paginación (sin scroll horizontal).
     */
    useEffect(() => {
        const tabs = tabsRef.current;

        if (!tabs) {
            return;
        }

        const observer = new ResizeObserver(([entry]) => {
            const width = entry.contentRect.width;

            const tabWidth = (tabs.firstElementChild as HTMLElement | null)?.offsetWidth || TAB_WIDTH;

            setVersionsPerPage(Math.max(1, Math.floor((width + TAB_GAP) / (tabWidth + TAB_GAP))));
        });

        observer.observe(tabs);

        return () => observer.disconnect();
    }, [isLoading]);

    const groups = useMemo(() => {
        const grouped = new Map<string, ChangelogData[]>();

        for (const entry of changelogData) {
            const group = getVersionGroup(entry.version);

            if (!grouped.has(group)) {
                grouped.set(group, []);
            }

            grouped.get(group)!.push(entry);
        }

        return Array.from(grouped.entries());
    }, [changelogData]);

    const totalPages = Math.max(1, Math.ceil(groups.length / versionsPerPage));

    const visibleGroups = useMemo(
        () => groups.slice(currentPage * versionsPerPage, (currentPage + 1) * versionsPerPage),
        [groups, currentPage, versionsPerPage] // Añadir versionsPerPage
    );

    const [activeVersion, setActiveVersion] = useState("");

    const activeEntries = useMemo(() => {
        return groups.find(([version]) => version === activeVersion)?.[1] ?? [];
    }, [groups, activeVersion]);

    useEffect(() => {
        async function fetchChangelog() {
            try {
                const response = await fetch("/api/changelog", {
                    method: "GET",
                    cache: "no-store"
                });

                if (!response.ok) {
                    throw new Error(`HTTP ${response.status}`);
                }

                const data = await response.json();

                setChangelogData(data);
            } catch {
                setChangelogData([]);
            }
        }

        void fetchChangelog();
    }, []);

    useEffect(() => {
        if (groups.length === 0) {
            setActiveVersion("");
            return;
        }

        setActiveVersion(current => {
            if (groups.some(([version]) => version === current)) {
                return current;
            }

            return groups[0][0];
        });
        setIsLoading(false);
    }, [groups]);

    useEffect(() => {
        setCurrentPage(page => Math.min(page, Math.max(0, totalPages - 1)));
    }, [totalPages]);

    return (
        <section className="changelog">
            {isLoading ? (
                <div
                    className="changelog-skeleton"
                    role="status"
                    aria-label="Cargando changelog"
                >
                    <Skeleton height={34} />

                    <Skeleton
                        width={160}
                        height={20}
                    />

                    <SkeletonList
                        count={2}
                        height={140}
                    />
                </div>
            ) : (
                <>
                    {/* Tabs */}
                    <div className="changelog-tabs-wrapper">
                        <div className="changelog-tabs-pagination">
                            <div className="changelog-tabs-pagination-buttons">
                                <PageButton
                                    icon={ChevronsLeft}
                                    label="Primera página"
                                    disabled={currentPage === 0}
                                    onClick={() => setCurrentPage(0)}
                                />

                                <PageButton
                                    icon={ChevronLeft}
                                    label="Página anterior"
                                    disabled={currentPage === 0}
                                    onClick={() => setCurrentPage(page => Math.max(0, page - 1))}
                                />
                            </div>

                            <div
                                ref={tabsRef}
                                className="changelog-tabs"
                                role="tablist"
                                aria-label="Versiones"
                            >
                                {visibleGroups.map(([version, entries]) => (
                                    <button
                                        key={version}
                                        type="button"
                                        role="tab"
                                        aria-selected={activeVersion === version}
                                        className={`changelog-tab ${activeVersion === version ? "changelog-tab--active" : ""}`}
                                        onClick={() => setActiveVersion(version)}
                                    >
                                        <span>v{version}</span>
                                        <small>{entries.length}</small>
                                    </button>
                                ))}
                            </div>

                            <div className="changelog-tabs-pagination-buttons">
                                <PageButton
                                    icon={ChevronRight}
                                    label="Página siguiente"
                                    disabled={currentPage >= totalPages - 1}
                                    onClick={() => setCurrentPage(page => Math.min(totalPages - 1, page + 1))}
                                />

                                <PageButton
                                    icon={ChevronsRight}
                                    label="Última página"
                                    disabled={currentPage >= totalPages - 1}
                                    onClick={() => setCurrentPage(totalPages - 1)}
                                />
                            </div>
                        </div>
                    </div>
                    {/* Contenido */}
                    <div className="changelog-content">
                        <div className="changelog-version-header">
                            <div className="changelog-version-title">
                                <span>VERSIÓN</span>

                                <h3>v{activeVersion}</h3>
                            </div>

                            <span className="changelog-version-count">
                                {activeEntries.length} {activeEntries.length === 1 ? "cambio" : "cambios"}
                            </span>
                        </div>

                        <div className="changelog-list">
                            {activeEntries.map(entry => (
                                <article
                                    key={`${entry.version}-${entry.date}`}
                                    className="changelog-entry"
                                >
                                    <div className="changelog-entry-marker">
                                        <div />
                                    </div>

                                    <div className="changelog-entry-content">
                                        <div className="changelog-entry-top">
                                            <div className="changelog-entry-version">
                                                <span>v{entry.version.replace(/^v/, "")}</span>

                                                <span className={`changelog-entry-type changelog-entry-type--${entry.type}`}>
                                                    {getVersionType(entry.type)}
                                                </span>
                                            </div>

                                            <time className="changelog-entry-date">
                                                <CalendarDays size={13} />
                                                {entry.date.split("-").reverse().join("/")}
                                            </time>
                                        </div>

                                        <div className="changelog-entry-description">
                                            <ChangelogDataComponent message={entry.description} />
                                        </div>
                                    </div>
                                </article>
                            ))}
                        </div>

                        {activeEntries.length === 0 && (
                            <div className="changelog-empty">
                                <PackageOpen size={28} />

                                <strong>No hay cambios</strong>

                                <span>No hay entradas disponibles para esta versión.</span>
                            </div>
                        )}
                    </div>
                </>
            )}
        </section>
    );
}
