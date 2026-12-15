// src/root.tsx

import "@/styles/main.scss";

import type { PropsWithChildren } from "react";
import { isRouteErrorResponse, Links, Meta, Outlet, Scripts, ScrollRestoration } from "react-router";

import type { Route } from "./+types/root";
import AppTooltip from "@/components/Layout/AppTooltip";
import { ToastProvider } from "@/components/Toast/ToastContext";

export const links: Route.LinksFunction = () => [{ rel: "icon", type: "image/png", href: "/icon.png" }];

export const meta: Route.MetaFunction = () => [
    { title: "Wavyn - Web" },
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

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
    const notFound = isRouteErrorResponse(error) && error.status === 404;

    return (
        <main className="login">
            <section className="login-card">
                <h1>{notFound ? "Página no encontrada" : "Ha ocurrido un error inesperado"}</h1>
                <p>{notFound ? "La dirección no existe." : "Vuelve a intentarlo en unos segundos."}</p>

                <a
                    href="/"
                    className="panel-button"
                >
                    Volver al inicio
                </a>
            </section>
        </main>
    );
}
