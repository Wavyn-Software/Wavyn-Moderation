// src/routes/update.tsx

import { CircleCheck, Download, LoaderCircle, RefreshCw, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import type { Route } from "./+types/update";
import PageHeader from "@/components/Layout/PageHeader";
import { useToast } from "@/components/Toast/ToastContext";
import { APP_VERSION } from "@/config/app";
import { apiRequest } from "@/lib/api";

export const meta: Route.MetaFunction = () => [{ title: "Actualización · Wavyn - Moderation" }];

type VersionStatus = "checking" | "available" | "up-to-date" | "error";

interface ChangelogEntry {
    version: string;
    type: "major" | "minor" | "patch";
    description: string;
    date: string;
}

/** El estado de la descarga (desktop/src/server/update.rs). */
interface UpdateInfo {
    status: "idle" | "downloading" | "ready" | "installing" | "completed" | "error";
    progress: number;
    downloaded: number;
    total: number;
    error?: string;
}

const IDLE: UpdateInfo = { status: "idle", progress: 0, downloaded: 0, total: 0 };

/** Lo guarda la página de la instalación (desktop/src/install.html) al volver aquí: la actualización ha ido bien. */
const UPDATED_VERSION_STORAGE_KEY = "wavyn-updated-version";

/** -1, 0 o 1, comparando cada número de la versión (1.2.10 > 1.2.9). */
function compareVersions(a: string, b: string) {
    const parts = (version: string) => version.replace(/^v/, "").split(".").map(Number);
    const [left, right] = [parts(a), parts(b)];

    for (let index = 0; index < Math.max(left.length, right.length); index++) {
        const difference = (left[index] || 0) - (right[index] || 0);
        if (difference !== 0) return Math.sign(difference);
    }

    return 0;
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);

/** Busca si hay una versión nueva, la descarga y la instala (la aplicación se cierra y se vuelve a abrir). */
export default function UpdatePage() {
    const toast = useToast();

    const [latestVersion, setLatestVersion] = useState<string | null>(null);
    const [status, setStatus] = useState<VersionStatus>("checking");
    const [error, setError] = useState<string | null>(null);
    const [update, setUpdate] = useState<UpdateInfo>(IDLE);
    const [changelog, setChangelog] = useState<ChangelogEntry[] | null>(null);

    useEffect(() => {
        // ?updated=<versión>: la ventana que abre la aplicación tras instalar una actualización. Se quita de la dirección
        // para que recargar no lo vuelva a avisar.
        const fromUrl = new URLSearchParams(window.location.search).get("updated");
        if (fromUrl !== null) window.history.replaceState(window.history.state, "", window.location.pathname);

        let updated = fromUrl;
        try {
            updated ??= sessionStorage.getItem(UPDATED_VERSION_STORAGE_KEY);
            sessionStorage.removeItem(UPDATED_VERSION_STORAGE_KEY);
        } catch {
            // Almacenamiento bloqueado: solo se pierde el aviso.
        }

        if (updated !== null) {
            toast.success({
                title: "Aplicación actualizada",
                message: updated ? `Wavyn - Moderation se ha actualizado a la v${updated}.` : undefined
            });
        }
    }, [toast]);

    useEffect(() => {
        apiRequest<ChangelogEntry[]>("/api/changelog")
            .then(data => setChangelog(Array.isArray(data) ? data : []))
            .catch((error: unknown) => {
                console.warn("[Actualización] No se pudo cargar el changelog:", error);
                setChangelog([]);
            });
    }, []);

    const checkVersion = useCallback(async () => {
        setStatus("checking");
        setError(null);

        try {
            const { version } = await apiRequest<{ version?: string }>("/api/update/version");
            if (!version) throw new Error("La respuesta no contiene una versión.");

            setLatestVersion(version);
            setStatus(compareVersions(APP_VERSION, version) < 0 ? "available" : "up-to-date");
        } catch (error) {
            setStatus("error");
            setError(errorMessage(error));
        }
    }, []);

    useEffect(() => {
        void checkVersion();
    }, [checkVersion]);

    // El progreso de la descarga, cada medio segundo mientras dura.
    useEffect(() => {
        if (update.status !== "downloading") return;

        const interval = window.setInterval(() => {
            apiRequest<UpdateInfo>("/api/update/status")
                .then(setUpdate)
                .catch((error: unknown) => setUpdate(current => ({ ...current, status: "error", error: errorMessage(error) })));
        }, 500);

        return () => window.clearInterval(interval);
    }, [update.status]);

    async function startDownload() {
        setUpdate({ ...IDLE, status: "downloading" });

        try {
            setUpdate(await apiRequest<UpdateInfo>("/api/update", { method: "POST" }));
        } catch (error) {
            setUpdate({ ...IDLE, status: "error", error: errorMessage(error) });
        }
    }

    async function install() {
        setUpdate(current => ({ ...current, status: "installing" }));

        try {
            await apiRequest("/api/update/install", { method: "POST", body: { version: latestVersion } });

            // La página de la instalación (desktop/src/install.html): vuelve aquí cuando responde la versión nueva.
            window.location.assign("/install");
        } catch (error) {
            setUpdate(current => ({ ...current, status: "error", error: errorMessage(error) }));
        }
    }

    /** Lo nuevo de la última versión o, si no se conoce, lo más reciente. */
    const latestChange = useMemo(() => {
        const normalize = (version: string) => version.replace(/^v/, "");

        return (
            changelog?.find(entry => latestVersion && normalize(entry.version) === normalize(latestVersion)) ??
            changelog?.[0] ??
            null
        );
    }, [changelog, latestVersion]);

    const checking = status === "checking";

    return (
        <main className="home">
            <PageHeader
                title="Actualización"
                subtitle="Comprueba si hay una versión nueva de Wavyn - Moderation."
            />

            <div className="update-grid">
                <section className="update-card">
                    <h2>Versión de la aplicación</h2>

                    <div className="update-rows">
                        <div className="update-row">
                            <span>Instalada</span>
                            <strong>v{APP_VERSION}</strong>
                        </div>

                        <div className="update-row">
                            <span>Última</span>
                            <strong>{latestVersion ? `v${latestVersion}` : "—"}</strong>
                        </div>

                        <div className={`update-row update-row--${status}`}>
                            <span>Estado</span>
                            <strong>
                                {checking && "Comprobando..."}
                                {status === "available" && "Hay una versión nueva"}
                                {status === "up-to-date" && "Tienes la última versión"}
                                {status === "error" && "No se pudo comprobar"}
                            </strong>
                        </div>
                    </div>

                    {error && <p className="update-error">{error}</p>}

                    {status === "available" && update.status === "downloading" && (
                        <div className="update-progress">
                            <span>
                                Descargando... {Math.round(update.progress)}%
                                {update.total > 0 && ` (${megabytes(update.downloaded)} MB / ${megabytes(update.total)} MB)`}
                            </span>

                            <div
                                className="update-progress__bar"
                                role="progressbar"
                                aria-label="Descarga de la actualización"
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={Math.round(update.progress)}
                            >
                                <div
                                    className="update-progress__fill"
                                    style={{ width: `${Math.min(100, Math.max(0, update.progress))}%` }}
                                />
                            </div>
                        </div>
                    )}

                    {update.status === "error" && update.error && <p className="update-error">{update.error}</p>}

                    <div className="update-actions">
                        {status !== "available" && (
                            <button
                                type="button"
                                className="panel-button"
                                disabled={checking}
                                onClick={() => void checkVersion()}
                            >
                                <RefreshCw
                                    size={14}
                                    className={checking ? "update-spin" : undefined}
                                />
                                {checking ? "Buscando..." : "Buscar actualizaciones"}
                            </button>
                        )}

                        {status === "available" && update.status === "idle" && (
                            <button
                                type="button"
                                className="panel-button panel-button--primary"
                                onClick={() => void startDownload()}
                            >
                                <Download size={14} />
                                Descargar la actualización
                            </button>
                        )}

                        {status === "available" && update.status === "error" && (
                            <button
                                type="button"
                                className="panel-button panel-button--primary"
                                onClick={() => void startDownload()}
                            >
                                <RotateCcw size={14} />
                                Reintentar la descarga
                            </button>
                        )}

                        {update.status === "ready" && (
                            <button
                                type="button"
                                className="panel-button panel-button--primary"
                                onClick={() => void install()}
                            >
                                <CircleCheck size={14} />
                                Instalar y reiniciar
                            </button>
                        )}

                        {update.status === "installing" && (
                            <button
                                type="button"
                                className="panel-button panel-button--primary"
                                disabled
                            >
                                <LoaderCircle
                                    size={14}
                                    className="update-spin"
                                />
                                Instalando...
                            </button>
                        )}
                    </div>
                </section>

                <section className="update-card">
                    <h2>Novedades</h2>

                    {changelog === null ? (
                        <p className="update-change__text">Cargando...</p>
                    ) : latestChange ? (
                        <div className="update-change">
                            <div className="update-change__meta">
                                <span className="update-change__version">v{latestChange.version.replace(/^v/, "")}</span>
                                <time>{latestChange.date.split("-").reverse().join("/")}</time>
                            </div>

                            <p className="update-change__text">{latestChange.description}</p>
                        </div>
                    ) : (
                        <p className="update-change__text">No hay información de las versiones.</p>
                    )}
                </section>
            </div>
        </main>
    );
}
