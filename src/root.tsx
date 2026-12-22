// src/root.tsx

import "@/styles/main.scss";

import { ArrowLeft, Compass, House, RotateCcw, TriangleAlert } from "lucide-react";
import type { PropsWithChildren } from "react";
import { isRouteErrorResponse, Links, Meta, Outlet, Scripts, ScrollRestoration, useLocation } from "react-router";

import type { Route } from "./+types/root";
import AppTooltip from "@/components/Layout/AppTooltip";
import { ToastProvider } from "@/components/Toast/ToastContext";

export const links: Route.LinksFunction = () => [{ rel: "icon", type: "image/png", href: "/icon.png" }];

export const meta: Route.MetaFunction = () => [
    { title: "Wavyn - Moderation" },
    { name: "description", content: "Modera los chats de Twitch, Kick y YouTube desde un solo sitio." }
];

export const middleware: Route.MiddlewareFunction[] = [
    async (_args, next) => {
        const response = await next();

        // Nadie puede incrustar el panel en otra web (clics de moderación engañosos).
        response.headers.set("Content-Security-Policy", "frame-ancestors 'none'");
        response.headers.set("X-Content-Type-Options", "nosniff");
        response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");

        return response;
    }
];

export function Layout({ children }: Readonly<PropsWithChildren>) {
    return (
        <html lang="es">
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
    return (
        <ToastProvider>
            <Outlet />
            <AppTooltip />
        </ToastProvider>
    );
}

/** La página de error: si la dirección no existe, cuál era y cómo volver; si algo ha fallado, volver a intentarlo. */
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
    const notFound = isRouteErrorResponse(error) && error.status === 404;
    const { pathname } = useLocation();
    const Icon = notFound ? Compass : TriangleAlert;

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

                <h1>{notFound ? "Página no encontrada" : "Ha ocurrido un error inesperado"}</h1>
                <p>
                    {notFound
                        ? "La dirección no existe o ya no está disponible."
                        : "Algo ha fallado al cargar la página. Vuelve a intentarlo en unos segundos."}
                </p>

                {notFound && <code className="error-page__path">{pathname}</code>}

                <div className="error-page__actions">
                    {notFound ? (
                        <button
                            type="button"
                            className="panel-button"
                            onClick={() => (history.length > 1 ? history.back() : location.assign("/"))}
                        >
                            <ArrowLeft size={14} />
                            Volver atrás
                        </button>
                    ) : (
                        <button
                            type="button"
                            className="panel-button"
                            onClick={() => location.reload()}
                        >
                            <RotateCcw size={14} />
                            Reintentar
                        </button>
                    )}

                    <a
                        href="/"
                        className="panel-button panel-button--primary"
                    >
                        <House size={14} />
                        Ir al inicio
                    </a>
                </div>
            </section>
        </main>
    );
}
