// src/components/Moderation/BlockedTermsSection.tsx

import { ExternalLink, Plus, Search, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { ColumnTitle } from "@/components/Moderation/ChatModesModule";
import { useToast } from "@wavyn/core/toast/ToastContext";
import { apiRequest } from "@wavyn/core/lib/api";
import { Platform } from "@wavyn/core/shared/Platform";
import type { BlockedTerm } from "@wavyn/core/shared/UnbanRequest";

const ENDPOINT = "/api/twitch/blocked-terms";

const errorText = (error: unknown) => (error instanceof Error ? error.message : "No se pudo completar la acción.");

interface Props {
    /** Se envía con cada petición (en la web, el canal). */
    extra?: Record<string, string>;
    /** El chat de Kick: su API no tiene términos bloqueados. */
    kickLink?: string | null;
    openLink: (url: string) => void;
}

/** Los términos bloqueados del chat de Twitch: buscarlos, añadirlos y quitarlos. */
export default function BlockedTermsSection({ extra, kickLink, openLink }: Readonly<Props>) {
    const toast = useToast();

    const [terms, setTerms] = useState<BlockedTerm[] | null>(null);
    const [needsReconnect, setNeedsReconnect] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [newTerm, setNewTerm] = useState("");
    const [search, setSearch] = useState("");
    const [busy, setBusy] = useState(false);

    const query = new URLSearchParams(extra).toString();

    const load = useCallback(async () => {
        try {
            const result = await apiRequest<{ terms?: BlockedTerm[]; needsReconnect?: boolean }>(
                `${ENDPOINT}${query ? `?${query}` : ""}`
            );

            setNeedsReconnect(Boolean(result.needsReconnect));
            setTerms(result.terms ?? []);
            setError(null);
        } catch (loadError) {
            setError(errorText(loadError));
        }
    }, [query]);

    useEffect(() => {
        void load();
    }, [load]);

    async function change(method: "POST" | "DELETE", body: Record<string, string>, done: string) {
        setBusy(true);

        try {
            await apiRequest(ENDPOINT, { method, body: { ...extra, ...body } });
            toast.success({ title: done, message: body.text ?? "Twitch" });
            await load();
            return true;
        } catch (changeError) {
            toast.error({ title: "No se pudo cambiar el término", message: errorText(changeError) });
            return false;
        } finally {
            setBusy(false);
        }
    }

    const filter = search.trim().toLowerCase();
    const shown = (terms ?? []).filter(term => term.text.toLowerCase().includes(filter));

    return (
        <div className="moderation-modes">
            <section>
                {kickLink && <ColumnTitle platform={Platform.Twitch} />}

                <p className="moderation-tools__notice">Twitch borra los mensajes que los contienen. Usa * como comodín.</p>

                {error && <p className="moderation-tools__notice">{error}</p>}
                {needsReconnect && (
                    <p className="moderation-tools__notice">
                        Vuelve a conectar la cuenta de Twitch para ver los términos bloqueados.
                    </p>
                )}

                {terms && !needsReconnect && (
                    <>
                        <form
                            className="moderation-tools__row"
                            onSubmit={event => {
                                event.preventDefault();
                                void change("POST", { text: newTerm.trim() }, "Término bloqueado").then(ok => {
                                    if (ok) setNewTerm("");
                                });
                            }}
                        >
                            <input
                                className="panel-input panel-text"
                                type="text"
                                maxLength={500}
                                value={newTerm}
                                disabled={busy}
                                placeholder="Término que bloquear"
                                aria-label="Término que bloquear"
                                onChange={event => setNewTerm(event.target.value)}
                            />
                            <button
                                type="submit"
                                className="panel-button"
                                disabled={busy || newTerm.trim().length < 2}
                            >
                                <Plus size={13} />
                                Bloquear
                            </button>
                        </form>

                        {terms.length > 8 && (
                            <div className="moderation-tools__search">
                                <Search size={14} />
                                <input
                                    className="panel-input panel-text"
                                    type="search"
                                    value={search}
                                    placeholder={`Buscar entre ${terms.length} términos...`}
                                    aria-label="Buscar un término"
                                    onChange={event => setSearch(event.target.value)}
                                />
                            </div>
                        )}

                        {terms.length === 0 ? (
                            <p className="moderation-tools__notice">No hay términos bloqueados.</p>
                        ) : (
                            <ul className="moderation-tools__terms">
                                {shown.map(term => (
                                    <li key={term.id}>
                                        <span
                                            title={
                                                term.expiresAt
                                                    ? `Caduca: ${new Date(term.expiresAt).toLocaleString("es-ES")}`
                                                    : undefined
                                            }
                                        >
                                            {term.text}
                                        </span>
                                        <button
                                            type="button"
                                            title="Quitar el término"
                                            aria-label={`Quitar ${term.text}`}
                                            disabled={busy}
                                            onClick={() =>
                                                void change("DELETE", { id: term.id, text: term.text }, "Término quitado")
                                            }
                                        >
                                            <Trash2 size={12} />
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </>
                )}

                {!terms && !error && <p className="moderation-tools__notice">Cargando...</p>}
            </section>

            {kickLink && (
                <section>
                    <ColumnTitle platform={Platform.Kick} />

                    <p>Kick no tiene términos bloqueados en su API: se gestionan en su chat.</p>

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
