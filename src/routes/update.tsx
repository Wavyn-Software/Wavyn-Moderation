// src/routes/update.tsx

import { CalendarDays, CheckCircle2, CircleCheck, Download, LoaderCircle, RefreshCw, RotateCcw, Sparkles } from "lucide-react";
import { Link } from "react-router";
import { useCallback, useEffect, useMemo, useState } from "react";

import { formatNumber, t } from "@wavyn/core/i18n";
import type { Route } from "./+types/update";
import PageHeader from "@wavyn/core/components/Layout/PageHeader";
import Skeleton from "@wavyn/core/components/ui/Skeleton";
import ChangelogDataComponent from "@wavyn/core/components/Update/ChangelogDataComponent";
import { useToast } from "@wavyn/core/toast/ToastContext";
import { APP_VERSION } from "@/config/app";

export const meta: Route.MetaFunction = () => [{ title: t("moderation.update.updateWavynModeration") }];

type VersionResponse = {
    version: string;
};

type VersionStatus = "checking" | "available" | "up-to-date" | "error";

type ChangelogEntry = {
    version: string;
    type: "major" | "minor" | "patch";
    description: string;
    date: string;
};

type UpdateStatus = "idle" | "downloading" | "ready" | "installing" | "completed" | "error";

type UpdateInfo = {
    status: UpdateStatus;
    progress: number;
    downloaded: number;
    total: number;
    installerPath?: string;
    error?: string;
};

const INITIAL_UPDATE_STATUS: UpdateInfo = {
    status: "idle",
    progress: 0,
    downloaded: 0,
    total: 0
};

/** Lo guarda la página de la instalación (desktop/src/install.html) al volver aquí: la actualización ha ido bien. */
const UPDATED_VERSION_STORAGE_KEY = "wavyn-updated-version";

function readStorage(storage: "localStorage" | "sessionStorage", key: string): string | null {
    try {
        return globalThis[storage].getItem(key);
    } catch {
        return null;
    }
}

function writeStorage(storage: "localStorage" | "sessionStorage", key: string, value: string | null) {
    try {
        if (value === null) globalThis[storage].removeItem(key);
        else globalThis[storage].setItem(key, value);
    } catch {
        // Almacenamiento bloqueado: solo se pierde el mensaje tras la actualización.
    }
}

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

function InfoRow({ label, children }: Readonly<{ label: string; children: React.ReactNode }>) {
    return (
        <div className="update-info-row">
            <div className="update-info-row-content">
                <span className="update-info-row-label">{label}</span>

                <span className="update-info-row-value">{children}</span>
            </div>
        </div>
    );
}

export default function UpdatePage() {
    const currentVersion = APP_VERSION;

    const [changelog, setChangelog] = useState<ChangelogEntry[]>([]);
    const [isLoading, setIsLoading] = useState(true);

    const [latestVersion, setLatestVersion] = useState<string | null>(null);
    const [status, setStatus] = useState<VersionStatus>("checking");
    const [error, setError] = useState<string | null>(null);

    const [update, setUpdate] = useState<UpdateInfo>(INITIAL_UPDATE_STATUS);
    const [updating, setUpdating] = useState(false);

    const toast = useToast();

    useEffect(() => {
        // ?updated=<versión>: la ventana que abre la aplicación al arrancar tras instalar una actualización. Se quita de
        // la dirección para que recargar no lo vuelva a avisar.
        const fromUrl = new URLSearchParams(window.location.search).get("updated");

        if (fromUrl !== null)
            window.history.replaceState(window.history.state, "", window.location.pathname + window.location.hash);

        const updatedVersion = fromUrl ?? readStorage("sessionStorage", UPDATED_VERSION_STORAGE_KEY);

        if (updatedVersion === null) return;

        writeStorage("sessionStorage", UPDATED_VERSION_STORAGE_KEY, null);

        toast.success({
            title: t("moderation.update.appUpdated"),
            message: updatedVersion
                ? t("moderation.update.wavynModerationHasBeenUpdatedTo", { version: updatedVersion })
                : undefined
        });
    }, [toast]);

    /*
     * Una sola petición con todo el changelog: el último cambio no depende de
     * que la comprobación de versión termine (si falla, se muestra el más reciente).
     */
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

                const data = (await response.json()) as ChangelogEntry[];

                setChangelog(Array.isArray(data) ? data : []);
            } catch (error) {
                console.error("❌ Error obteniendo el changelog:", error);

                setChangelog([]);
            } finally {
                setIsLoading(false);
            }
        }

        void fetchChangelog();
    }, []);

    /** Cambios de la última versión disponible o, si no se conoce, los más recientes. */
    const latestChange = useMemo(() => {
        const normalize = (version: string) => version.replace(/^v/, "");

        return (
            (latestVersion && changelog.find(entry => normalize(entry.version) === normalize(latestVersion))) ||
            changelog[0] ||
            null
        );
    }, [changelog, latestVersion]);

    /** Comprueba la última versión publicada: al abrir la página y con "Buscar actualizaciones". */
    const checkLatestVersion = useCallback(async () => {
        try {
            setStatus("checking");
            setError(null);

            const response = await fetch("/api/update/version", {
                method: "GET",
                cache: "no-store"
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }

            const data = (await response.json()) as VersionResponse;

            if (!data.version) {
                throw new Error(t("moderation.update.theResponseDoesntContainAVersion"));
            }

            setLatestVersion(data.version);

            const comparison = compareVersions(currentVersion, data.version);

            setStatus(comparison < 0 ? "available" : "up-to-date");
        } catch (error) {
            console.error("❌ Error comprobando versión:", error);

            setStatus("error");

            setError(error instanceof Error ? error.message : String(error));
        }
    }, [currentVersion]);

    useEffect(() => {
        void checkLatestVersion();
    }, [checkLatestVersion]);

    useEffect(() => {
        if (update.status !== "downloading") {
            return;
        }

        const interval = window.setInterval(() => {
            void fetchUpdateStatus();
        }, 500);

        return () => {
            window.clearInterval(interval);
        };
    }, [update.status]);

    async function fetchUpdateStatus() {
        try {
            const response = await fetch("/api/update/status", {
                method: "GET",
                cache: "no-store"
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }

            const data = (await response.json()) as UpdateInfo;

            setUpdate(data);

            if (data.status === "ready") {
                setUpdating(false);
            }
        } catch (error) {
            console.error("❌ Error obteniendo estado de actualización:", error);

            setUpdating(false);

            setUpdate(current => ({
                ...current,
                status: "error",
                error: error instanceof Error ? error.message : String(error)
            }));
        }
    }

    async function installUpdate() {
        try {
            setUpdate(current => ({
                ...current,
                status: "installing"
            }));

            const response = await fetch("/api/update/install", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({ version: latestVersion })
            });

            if (!response.ok) {
                const data = (await response.json().catch(() => null)) as { error?: unknown } | null;

                throw new Error(typeof data?.error === "string" ? data.error : `HTTP ${response.status}`);
            }

            // La página estática de la instalación (desktop/src/install.html): la sirve la app y, mientras el
            // instalador la sustituye, su actualizador. Vuelve aquí cuando la nueva versión responde.
            globalThis.location.assign("/install");
        } catch (error) {
            console.error("❌ Error instalando actualización:", error);

            setUpdating(false);

            setUpdate(current => ({
                ...current,
                status: "error",
                error: error instanceof Error ? error.message : String(error)
            }));
        }
    }

    async function startUpdate() {
        if (updating) {
            return;
        }

        try {
            setUpdating(true);
            setError(null);

            // Mostramos inmediatamente el estado de descarga.
            setUpdate({
                status: "downloading",
                progress: 0,
                downloaded: 0,
                total: 0
            });

            const response = await fetch("/api/update", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                }
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }

            const data = (await response.json()) as UpdateInfo;

            setUpdate(data);
        } catch (error) {
            console.error("❌ Error iniciando actualización:", error);

            setUpdating(false);

            setUpdate({
                status: "error",
                progress: 0,
                downloaded: 0,
                total: 0,
                error: error instanceof Error ? error.message : String(error)
            });
        }
    }

    const isChecking = status === "checking";
    const updateAvailable = status === "available";
    const upToDate = status === "up-to-date";

    return (
        <main className="update-page">
            <PageHeader
                title={t("moderation.update.update")}
                subtitle={t("moderation.update.checkWhetherThereIsANew")}
            />

            <div className="update-page-workspace">
                <section className="update-page-settings">
                    <div className="update-card-header">
                        <div className="update-card-header-icon">
                            <RefreshCw size={20} />
                        </div>

                        <div className="update-card-header-content">
                            <h2>{t("moderation.update.wavynModerationUpdate")}</h2>

                            <p>{t("moderation.update.checkAndManageTheAppVersion")}</p>
                        </div>
                    </div>

                    <div className="update-card-body">
                        <div className="update-info">
                            <InfoRow label={t("moderation.update.installedVersion")}>v{currentVersion}</InfoRow>

                            <InfoRow label={t("moderation.update.latestVersion")}>
                                {isChecking ? (
                                    <Skeleton
                                        width={48}
                                        height={12}
                                    />
                                ) : latestVersion ? (
                                    `v${latestVersion}`
                                ) : (
                                    "—"
                                )}
                            </InfoRow>

                            <div className={`update-info-row update-info-row--status update-info-row--${status}`}>
                                <div className="update-info-row-status-icon">
                                    {isChecking && (
                                        <RefreshCw
                                            size={15}
                                            className="update-status-spinner"
                                        />
                                    )}

                                    {updateAvailable && <Sparkles size={15} />}

                                    {upToDate && <CheckCircle2 size={15} />}

                                    {status === "error" && <RefreshCw size={15} />}
                                </div>

                                <div className="update-info-row-content">
                                    <span className="update-info-row-label">{t("moderation.update.status")}</span>

                                    <span className="update-info-row-value">
                                        {isChecking && t("moderation.update.checkingVersion")}

                                        {updateAvailable && t("moderation.update.newVersionAvailable")}

                                        {upToDate && t("moderation.update.youAreUsingTheLatestVersion")}

                                        {status === "error" && t("moderation.update.couldntCheckTheVersion")}
                                    </span>
                                </div>
                            </div>

                            {error && <div className="update-error">{error}</div>}
                        </div>

                        {!updateAvailable && (
                            <div className="update-actions">
                                <button
                                    type="button"
                                    className="update-action"
                                    onClick={() => {
                                        void checkLatestVersion();
                                    }}
                                    disabled={isChecking}
                                >
                                    <RefreshCw
                                        size={14}
                                        className={isChecking ? "update-status-spinner" : undefined}
                                    />
                                    {isChecking
                                        ? t("moderation.update.checkingForUpdates")
                                        : t("moderation.homePage.checkForUpdates")}
                                </button>
                            </div>
                        )}

                        {updateAvailable && (
                            <div className="update-actions">
                                {update.status === "downloading" && (
                                    <div className="update-download-progress">
                                        <div className="update-download-progress-header">
                                            <div className="update-download-progress-label">
                                                <Download size={14} />

                                                <span>{t("moderation.update.downloadingUpdate")}</span>
                                            </div>

                                            <span>{Math.round(update.progress)}%</span>
                                        </div>

                                        <div
                                            className="update-download-progress-bar"
                                            role="progressbar"
                                            aria-label={t("moderation.update.updateDownload")}
                                            aria-valuemin={0}
                                            aria-valuemax={100}
                                            aria-valuenow={Math.round(update.progress)}
                                        >
                                            <div
                                                className="update-download-progress-bar-fill"
                                                style={{
                                                    width: `${Math.min(100, Math.max(0, update.progress))}%`
                                                }}
                                            />
                                        </div>

                                        {update.total > 0 && (
                                            <div className="update-download-progress-size">
                                                {formatNumber(update.downloaded / 1024 / 1024, {
                                                    minimumFractionDigits: 1,
                                                    maximumFractionDigits: 1
                                                })}{" "}
                                                MB /{" "}
                                                {formatNumber(update.total / 1024 / 1024, {
                                                    minimumFractionDigits: 1,
                                                    maximumFractionDigits: 1
                                                })}{" "}
                                                MB
                                            </div>
                                        )}
                                    </div>
                                )}

                                {update.status === "ready" && (
                                    <button
                                        type="button"
                                        className="update-action update-action--primary"
                                        onClick={() => {
                                            void installUpdate();
                                        }}
                                    >
                                        <CircleCheck size={14} />
                                        {t("moderation.update.installUpdate")}
                                    </button>
                                )}

                                {update.status === "installing" && (
                                    <button
                                        type="button"
                                        className="update-action update-action--primary"
                                        disabled
                                    >
                                        <LoaderCircle
                                            size={14}
                                            className="update-status-spinner"
                                        />
                                        {t("moderation.update.installingUpdate")}
                                    </button>
                                )}

                                {update.status === "idle" && (
                                    <button
                                        type="button"
                                        className="update-action update-action--primary"
                                        onClick={() => {
                                            void startUpdate();
                                        }}
                                        disabled={updating}
                                    >
                                        <Download size={14} />
                                        {t("moderation.update.downloadUpdate")}
                                    </button>
                                )}

                                {update.status === "error" && (
                                    <button
                                        type="button"
                                        className="update-action update-action--primary"
                                        onClick={() => {
                                            void startUpdate();
                                        }}
                                    >
                                        <RotateCcw size={14} />
                                        {t("moderation.update.retryDownload")}
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                </section>

                <section className="update-page-changelog">
                    <>
                        <div className="update-changelog-header">
                            <div className="update-changelog-header-icon">
                                <Sparkles size={18} />
                            </div>

                            <div className="update-changelog-header-content">
                                <h2>{t("moderation.update.latestChange")}</h2>

                                <p>{t("moderation.update.whatsNewInTheMostRecent")}</p>
                            </div>

                            <Link
                                to="/changelog"
                                className="update-changelog-header-link"
                            >
                                {t("moderation.update.seeAllChanges")}
                            </Link>
                        </div>

                        <div className="update-changelog-body">
                            {isLoading ? (
                                <div
                                    className="update-changelog-skeleton"
                                    role="status"
                                    aria-label={t("moderation.update.loadingLatestChange")}
                                >
                                    <Skeleton
                                        width={150}
                                        height={18}
                                    />
                                    <Skeleton
                                        width={90}
                                        height={12}
                                    />
                                    <Skeleton height={120} />
                                </div>
                            ) : latestChange ? (
                                <>
                                    <div className="update-changelog-version">
                                        <span className="update-changelog-version-number">
                                            v{latestChange.version?.replace(/^v/, "")}
                                        </span>

                                        <span className={`update-changelog-type update-changelog-type--${latestChange.type}`}>
                                            {latestChange.type === "major" && "Major"}
                                            {latestChange.type === "minor" && "Minor"}
                                            {latestChange.type === "patch" && "Patch"}
                                        </span>
                                    </div>

                                    <div className="update-changelog-date">
                                        <CalendarDays size={14} />

                                        <time>{latestChange.date.split("-").reverse().join("/")}</time>
                                    </div>

                                    <div className="update-changelog-description">
                                        <ChangelogDataComponent message={latestChange.description} />
                                    </div>
                                </>
                            ) : (
                                <div className="update-changelog-empty">
                                    <span>{t("moderation.update.noInformationAvailable")}</span>
                                </div>
                            )}
                        </div>
                    </>
                </section>
            </div>
        </main>
    );
}
