// src/routes/api/auth/start.ts

import { redirect } from "react-router";

import type { Route } from "./+types/start";
import { getAuth } from "@/.server/auth";
import { getSessionUser } from "@/.server/session";
import { isProvider } from "@/shared/Profile";

/** Va a la página de la plataforma para iniciar sesión o, con la sesión iniciada, para vincular la cuenta. */
export async function loader({ request, params: { provider } }: Route.LoaderArgs) {
    if (!isProvider(provider)) return redirect("/");

    const user = await getSessionUser(request);
    // Al vincular se vuelve al perfil; al iniciar sesión, al inicio.
    const back = `${user ? "/profile" : "/"}?provider=${provider}`;
    const options = { headers: request.headers, returnHeaders: true } as const;

    try {
        const { api } = await getAuth();
        const { response, headers } = user
            ? await api.linkSocialAccount({
                  ...options,
                  body: { provider, callbackURL: `${back}&linked=1`, errorCallbackURL: back }
              })
            : await api.signInSocial({ ...options, body: { provider, callbackURL: "/", errorCallbackURL: back } });

        if (!response.url) throw new Error("Better Auth no ha devuelto la dirección de la plataforma");

        // Con la cookie que ata el inicio de sesión a este navegador.
        return redirect(response.url, { headers: headers.getSetCookie().map(cookie => ["Set-Cookie", cookie]) });
    } catch (error) {
        const notConfigured = (error as { body?: { code?: string } }).body?.code === "PROVIDER_NOT_FOUND";

        if (!notConfigured) console.error(`[OAuth] No se pudo empezar con ${provider}:`, error);

        return redirect(`${back}&error=${notConfigured ? "not_configured" : "unexpected"}`);
    }
}
