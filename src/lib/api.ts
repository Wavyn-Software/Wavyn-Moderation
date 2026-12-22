// src/lib/api.ts

interface ApiRequestOptions {
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

    /** Se envía como JSON. */
    body?: unknown;

    /** Termina aunque se cierre la página. */
    keepalive?: boolean;

    /** Mensaje si la respuesta de error no trae `{ error }`. */
    fallbackError?: string;
}

/**
 * Error de una petición a la API: incluye el código HTTP de la respuesta.
 */
export class ApiError extends Error {
    constructor(
        message: string,
        readonly status: number
    ) {
        super(message);
    }
}

/**
 * Petición a la API de la aplicación. Devuelve el JSON de la respuesta
 * y, si falla, lanza un `Error` con el mensaje `error` que envía el servidor.
 */
export async function apiRequest<T = unknown>(
    url: string,
    { method = "GET", body, keepalive, fallbackError }: ApiRequestOptions = {}
): Promise<T> {
    const response = await fetch(url, {
        method,
        cache: "no-store",
        keepalive,
        ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    });

    if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;

        throw new ApiError(data?.error ?? fallbackError ?? `La petición ha fallado (HTTP ${response.status}).`, response.status);
    }

    const text = await response.text();

    return (text ? JSON.parse(text) : undefined) as T;
}
