// src/.server/session.ts

import { getAuth } from "@/.server/auth";

export interface SessionUser {
    id: string;
    name: string;
    image?: string | null;
}

/** El perfil de la sesión, o null si no se ha iniciado. */
export async function getSessionUser({ headers }: Request): Promise<SessionUser | null> {
    const { api } = await getAuth();

    return (await api.getSession({ headers, query: { disableRefresh: true } }))?.user ?? null;
}

/** Como `getSessionUser`, pero alarga la sesión en uso: `headers` lleva la cookie nueva, que hay que enviar. */
export async function renewSession({ headers }: Request): Promise<{ user: SessionUser | null; headers: Headers }> {
    const { api } = await getAuth();
    const session = await api.getSession({ headers, returnHeaders: true });

    return { user: session.response?.user ?? null, headers: session.headers };
}
