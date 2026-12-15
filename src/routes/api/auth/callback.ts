// src/routes/api/auth/callback.ts

import type { Route } from "./+types/callback";
import { getAuth } from "@/.server/auth";

/**
 * Vuelta de la plataforma. Es la única ruta de Better Auth que se publica: las demás (leer los tokens, cambiar el
 * perfil...) no hacen falta desde el navegador.
 */
export async function loader({ request }: Route.LoaderArgs) {
    return (await getAuth()).handler(request);
}
