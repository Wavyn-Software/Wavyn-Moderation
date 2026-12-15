// src/.server/http.ts

import { renewSession, type SessionUser } from "@/.server/session";

/** Error con un mensaje que se puede enseñar al usuario. */
export class HttpError extends Error {
    constructor(
        readonly status: number,
        message: string
    ) {
        super(message);
    }
}

interface Context<P> {
    request: Request;
    user: SessionUser;
    params: P;
    query: URLSearchParams;
    /** El cuerpo JSON de la petición (un objeto vacío si no es válido). */
    body: Record<string, unknown>;
}

type Handler<P> = (context: Context<P>) => unknown;

/** Las acciones solo se aceptan desde la propia web (la cookie de sesión es SameSite=Lax; esto cubre los subdominios). */
function isSameOrigin(request: Request): boolean {
    const origin = request.headers.get("origin");
    if (!origin) return false;

    try {
        return new URL(origin).host === (request.headers.get("x-forwarded-host") ?? request.headers.get("host"));
    } catch {
        return false;
    }
}

/**
 * Ruta de la API con sesión iniciada: comprueba el origen, lee el cuerpo y convierte los errores en `{ error }`.
 */
export function route<P = unknown>(handler: Handler<P>) {
    return async ({ request, params }: { request: Request; params: unknown }): Promise<Response> => {
        try {
            if (request.method !== "GET" && !isSameOrigin(request)) throw new HttpError(403, "Petición no permitida.");

            const { user, headers } = await renewSession(request);
            if (!user) throw new HttpError(401, "La sesión ha caducado. Vuelve a iniciar sesión.");

            const json: unknown = request.method === "GET" ? null : await request.json().catch(() => null);
            const body = json && typeof json === "object" ? (json as Record<string, unknown>) : {};

            const result = await handler({ request, user, params: params as P, query: new URL(request.url).searchParams, body });

            if (result instanceof Response) return result;

            headers.set("Cache-Control", "no-store");

            return Response.json(result === undefined ? { success: true } : result, { headers });
        } catch (error) {
            if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });

            console.error(`[API] ${request.method} ${new URL(request.url).pathname}:`, error);

            return Response.json({ error: "Ha ocurrido un error inesperado. Inténtalo de nuevo." }, { status: 500 });
        }
    };
}

/** Como `route`, para las peticiones que no son GET: un manejador por método. */
export function actions<P = unknown>(handlers: Partial<Record<"POST" | "PUT" | "DELETE", Handler<P>>>) {
    return route<P>(context => {
        const handler = handlers[context.request.method as keyof typeof handlers];
        if (!handler) throw new HttpError(405, "Método no permitido.");

        return handler(context);
    });
}

/** Un campo de texto obligatorio. */
export function text(value: unknown, message: string, maxLength = 500): string {
    const result = typeof value === "string" ? value.trim() : "";

    if (!result) throw new HttpError(400, message);
    if (result.length > maxLength) throw new HttpError(400, `El texto no puede superar los ${maxLength} caracteres.`);

    return result;
}

/** Un identificador numérico (usuarios y canales de Twitch y Kick). */
export function numericId(value: unknown, message: string): string {
    const result = typeof value === "string" ? value : "";

    if (!/^\d{1,15}$/.test(result)) throw new HttpError(400, message);

    return result;
}
