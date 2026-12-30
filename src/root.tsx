// src/root.tsx

import "@/styles/main.scss";

import { ArrowLeft, Bug, Compass, House, RotateCcw, TriangleAlert } from "lucide-react";
import * as Sentry from "@sentry/react";
import { type PropsWithChildren, useEffect } from "react";
import { isRouteErrorResponse, Links, Meta, Outlet, Scripts, ScrollRestoration, useLocation } from "react-router";

import { t } from "@wavyn/core/i18n";
import useTranslation from "@wavyn/core/i18n/useTranslation";
import useAppUpdate from "@wavyn/core/hooks/useAppUpdate";
import useAppNavigation from "@/hooks/useAppNavigation";
import type { Route } from "./+types/root";
import AppTooltip from "@wavyn/core/components/Layout/AppTooltip";
import LoginWindows from "@/components/Layout/LoginWindows";
import StreamWindow from "@/components/Layout/StreamWindow";
import { ToastProvider } from "@wavyn/core/toast/ToastContext";
import { issueUrl } from "@wavyn/core/lib/project";
import { APP_VERSION } from "@/config/app";

export const links: Route.LinksFunction = () => [{ rel: "icon", type: "image/png", href: "/icon.png" }];

export const meta: Route.MetaFunction = () => [
    { title: "Wavyn - Moderation" },
    { name: "description", content: t("moderation.description") }
];

export function Layout({ children }: Readonly<PropsWithChildren>) {
    const { locale } = useTranslation();

    return (
        <html lang={locale}>
            <head>
                <meta charSet="utf-8" />
                <meta
                    name="viewport"
                    content="width=device-width, initial-scale=1"
                />
                <meta
                    name="theme-color"
                    content="#080d16"
                />
                <Meta />
                <Links />
            </head>
            <body>
                {children}
                <ScrollRestoration />
                <Scripts />
            </body>
        </html>
    );
}

export default function App() {
    const { locale } = useTranslation();

    // Las páginas abiertas, también las de OBS, se recargan al actualizarse la aplicación.
    useAppUpdate();
    useAppNavigation();

    return (
        <ToastProvider>
            {/* Al cambiar de idioma se vuelve a montar la página: sus textos se piden al pintarla. */}
            <Outlet key={locale} />
            <StreamWindow />
            <AppTooltip />
            <LoginWindows />
        </ToastProvider>
    );
}

/** Mientras arranca la página y carga sus datos (la API de la aplicación responde enseguida): el fondo vacío. */
export function HydrateFallback() {
    return null;
}

/** La página de error: si la dirección no existe, cuál era y cómo volver; si algo ha fallado, volver a intentarlo. */
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
    const notFound = isRouteErrorResponse(error) && error.status === 404;
    const { pathname } = useLocation();
    const Icon = notFound ? Compass : TriangleAlert;

    useEffect(() => {
        if (!isRouteErrorResponse(error)) Sentry.captureException(error);
    }, [error]);

    return (
        <main className="login">
            <section className={`login-card error-page ${notFound ? "" : "error-page--failed"}`}>
                <div
                    className="error-page__code"
                    aria-hidden="true"
                >
                    {notFound ? "404" : "Error"}
                </div>

                <span className="error-page__icon">
                    <Icon size={22} />
                </span>

                <h1>{notFound ? t("error.notFound") : t("error.title")}</h1>
                <p>{notFound ? t("error.notFoundMessage") : t("error.message")}</p>

                {notFound && <code className="error-page__path">{pathname}</code>}

                <div className="error-page__actions">
                    {notFound ? (
                        <button
                            type="button"
                            className="panel-button"
                            onClick={() => (history.length > 1 ? history.back() : location.assign("/"))}
                        >
                            <ArrowLeft size={14} />
                            {t("error.back")}
                        </button>
                    ) : (
                        <button
                            type="button"
                            className="panel-button"
                            onClick={() => location.reload()}
                        >
                            <RotateCcw size={14} />
                            {t("error.retry")}
                        </button>
                    )}

                    {!notFound && (
                        <a
                            className="panel-button"
                            href={issueUrl("Wavyn-Moderation", "bug", APP_VERSION)}
                            target="_blank"
                            rel="noreferrer"
                        >
                            <Bug size={14} />
                            {t("project.reportBug")}
                        </a>
                    )}

                    <a
                        href="/"
                        className="panel-button panel-button--primary"
                    >
                        <House size={14} />
                        {t("error.home")}
                    </a>
                </div>
            </section>
        </main>
    );
}
