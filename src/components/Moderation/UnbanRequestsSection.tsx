// src/components/Moderation/UnbanRequestsSection.tsx

import { Check, ExternalLink, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { ColumnTitle } from "@/components/Moderation/ChatModesModule";
import { useToast } from "@wavyn/core/toast/ToastContext";
import { apiRequest } from "@wavyn/core/lib/api";
import { Platform } from "@wavyn/core/shared/Platform";
import type { UnbanRequest } from "@wavyn/core/shared/UnbanRequest";

const ENDPOINT = "/api/twitch/unban-requests";
const REFRESH_MS = 30_000;

const errorText = (error: unknown) => (error instanceof Error ? error.message : "No se pudo completar la acción.");

interface Props {
    /** Se envía con cada petición (en la web, el canal). */
    extra?: Record<string, string>;
    /** El chat de Kick: su API no tiene solicitudes de desbaneo. */
    kickLink?: string | null;
    openLink: (url: string) => void;
    /** Cuántas hay pendientes, para el título del botón. */
    onCount?: (count: number) => void;
}

/** Las solicitudes de desbaneo pendientes de Twitch: aceptarlas (desbanea) o rechazarlas, con una respuesta opcional. */
export default function UnbanRequestsSection({ extra, kickLink, openLink, onCount }: Readonly<Props>) {
    const toast = useToast();

    const [requests, setRequests] = useState<UnbanRequest[] | null>(null);
    const [needsReconnect, setNeedsReconnect] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [answers, setAnswers] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState<string | null>(null);

    const query = new URLSearchParams(extra).toString();

    const load = useCallback(async () => {
        try {
            const result = await apiRequest<{ requests?: UnbanRequest[]; needsReconnect?: boolean }>(
                `${ENDPOINT}${query ? `?${query}` : ""}`
            );

            setNeedsReconnect(Boolean(result.needsReconnect));
            setRequests(result.requests ?? []);
            setError(null);
            onCount?.(result.requests?.length ?? 0);
        } catch (loadError) {
            setError(errorText(loadError));
        }
    }, [query, onCount]);

    useEffect(() => {
        void load();
        const timer = setInterval(() => void load(), REFRESH_MS);

        return () => clearInterval(timer);
    }, [load]);

    async function resolve(request: UnbanRequest, approve: boolean) {
        setBusy(request.id);

        try {
            await apiRequest(ENDPOINT, {
                method: "PUT",
                body: { ...extra, id: request.id, approve, resolution: answers[request.id] }
            });
            toast.success({
                title: approve ? "Solicitud aceptada" : "Solicitud rechazada",
                message: approve ? `${request.userName} ya no está baneado.` : request.userName
            });
            await load();
        } catch (resolveError) {
            toast.error({ title: "No se pudo responder la solicitud", message: errorText(resolveError) });
        } finally {
            setBusy(null);
        }
    }

    return (
        <div className="moderation-modes">
            <section>
                {kickLink && <ColumnTitle platform={Platform.Twitch} />}

                <p className="moderation-tools__notice">Al aceptar una, se quita el baneo.</p>

                {error && <p className="moderation-tools__notice">{error}</p>}
                {needsReconnect && (
                    <p className="moderation-tools__notice">
                        Vuelve a conectar la cuenta de Twitch para ver las solicitudes de desbaneo.
                    </p>
                )}
                {requests && !needsReconnect && requests.length === 0 && (
                    <p className="moderation-tools__notice">No hay solicitudes pendientes.</p>
                )}
                {!requests && !error && <p className="moderation-tools__notice">Cargando...</p>}

                {requests && requests.length > 0 && (
                    <ul className="moderation-tools__list">
                        {requests.map(request => (
                            <li
                                key={request.id}
                                className="moderation-tools__item"
                            >
                                <div className="moderation-tools__head">
                                    <strong>{request.userName}</strong>
                                    {request.createdAt && <small>{new Date(request.createdAt).toLocaleString("es-ES")}</small>}
                                </div>

                                <p className="moderation-tools__text">{request.text || "Sin mensaje."}</p>

                                <input
                                    className="panel-input panel-text"
                                    type="text"
                                    maxLength={500}
                                    value={answers[request.id] ?? ""}
                                    disabled={busy === request.id}
                                    placeholder="Respuesta para el usuario (opcional)"
                                    aria-label={`Respuesta para ${request.userName}`}
                                    onChange={event => setAnswers(current => ({ ...current, [request.id]: event.target.value }))}
                                />

                                <div className="moderation-tools__actions">
                                    <button
                                        type="button"
                                        className="panel-button"
                                        disabled={busy === request.id}
                                        onClick={() => void resolve(request, true)}
                                    >
                                        <Check size={13} />
                                        Aceptar y desbanear
                                    </button>
                                    <button
                                        type="button"
                                        className="panel-button"
                                        disabled={busy === request.id}
                                        onClick={() => void resolve(request, false)}
                                    >
                                        <X size={13} />
                                        Rechazar
                                    </button>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            {kickLink && (
                <section>
                    <ColumnTitle platform={Platform.Kick} />

                    <p>Kick no tiene solicitudes de desbaneo en su API: se gestionan en su chat.</p>

                    <button
                        type="button"
                        className="panel-button"
                        onClick={() => openLink(kickLink)}
                    >
                        Abrir el chat de Kick
                        <ExternalLink size={13} />
                    </button>
                </section>
            )}
        </div>
    );
}
