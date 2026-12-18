// src/components/MultiChat/KickRewardsSection.tsx

import { ExternalLink, Pause, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import PanelSection from "@/components/Panel/PanelSection";
import { useToast } from "@/components/Toast/ToastContext";
import { apiRequest } from "@/lib/api";
import type { KickReward, KickRewards } from "@/shared/KickReward";

const ENDPOINT = "/api/kick/rewards";
const MAX_REWARDS = 50;

const errorText = (error: unknown) => (error instanceof Error ? error.message : "No se pudo completar la acción.");

type Draft = Omit<KickReward, "id" | "paused"> & { id?: string };

const EMPTY: Draft = {
    title: "",
    description: "",
    cost: 100,
    color: "#00e701",
    enabled: true,
    userInput: false,
    skipQueue: false
};

interface Props {
    /** Se envía con cada petición (en la web, el canal). */
    extra?: Record<string, string>;
    /** Donde se gestionan las de Twitch. */
    twitchLink?: string | null;
    openLink: (url: string) => void;
}

/** Las recompensas de puntos de Kick: crearlas, editarlas, pausarlas y borrarlas. Las de Twitch, en su panel. */
export default function KickRewardsSection({ extra, twitchLink, openLink }: Readonly<Props>) {
    const toast = useToast();

    const [data, setData] = useState<KickRewards | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [draft, setDraft] = useState<Draft | null>(null);
    const [busy, setBusy] = useState(false);

    const query = new URLSearchParams(extra).toString();

    const load = useCallback(async () => {
        try {
            setData(await apiRequest<KickRewards>(`${ENDPOINT}${query ? `?${query}` : ""}`));
            setError(null);
        } catch (loadError) {
            setError(errorText(loadError));
        }
    }, [query]);

    useEffect(() => {
        void load();
    }, [load]);

    async function send(method: "POST" | "PUT" | "DELETE", body: Record<string, unknown>, done: string) {
        setBusy(true);

        try {
            await apiRequest(ENDPOINT, { method, body: { ...extra, ...body } });
            toast.success({ title: done, message: "Kick" });
            await load();
            return true;
        } catch (sendError) {
            toast.error({ title: "No se pudo cambiar la recompensa", message: errorText(sendError) });
            return false;
        } finally {
            setBusy(false);
        }
    }

    async function save() {
        if (!draft) return;

        const { id, ...fields } = draft;
        const ok = id
            ? await send("PUT", { id, ...fields }, "Recompensa guardada")
            : await send("POST", fields, "Recompensa creada");

        if (ok) setDraft(null);
    }

    const rewards = data?.rewards ?? [];
    const twitch = twitchLink && (
        <button
            type="button"
            className="panel-button"
            onClick={() => openLink(twitchLink)}
        >
            Recompensas de Twitch
            <ExternalLink size={13} />
        </button>
    );

    return (
        <PanelSection
            title="Recompensas de Kick"
            description="Kick solo deja editar o borrar desde aquí las creadas con Wavyn."
        >
            {error && <p className="stream-info__notice">{error}</p>}
            {!data && !error && <p className="stream-info__notice">Cargando...</p>}
            {data?.needsReconnect && (
                <p className="stream-info__notice">Vuelve a conectar la cuenta de Kick para gestionar sus recompensas.</p>
            )}

            {data && !data.needsReconnect && (
                <>
                    {rewards.length === 0 && <p className="stream-info__notice">El canal no tiene recompensas.</p>}

                    <ul className="kick-rewards">
                        {rewards.map(reward => (
                            <li
                                key={reward.id}
                                className={reward.enabled ? "kick-rewards__item" : "kick-rewards__item kick-rewards__item--off"}
                            >
                                <span
                                    className="kick-rewards__color"
                                    style={{ background: reward.color || "#00e701" }}
                                />
                                <span className="kick-rewards__text">
                                    <strong>{reward.title}</strong>
                                    <small>
                                        {reward.cost.toLocaleString("es-ES")} puntos
                                        {!reward.enabled ? " · desactivada" : reward.paused ? " · en pausa" : ""}
                                    </small>
                                </span>

                                <button
                                    type="button"
                                    className="kick-rewards__button"
                                    title={reward.paused ? "Reanudar" : "Pausar"}
                                    disabled={busy}
                                    onClick={() =>
                                        void send(
                                            "PUT",
                                            { id: reward.id, paused: !reward.paused },
                                            reward.paused ? "Recompensa reanudada" : "Recompensa en pausa"
                                        )
                                    }
                                >
                                    {reward.paused ? <Play size={13} /> : <Pause size={13} />}
                                </button>
                                <button
                                    type="button"
                                    className="kick-rewards__button"
                                    title="Editar"
                                    disabled={busy}
                                    onClick={() => setDraft({ ...reward, color: reward.color || EMPTY.color })}
                                >
                                    <Pencil size={13} />
                                </button>
                                <button
                                    type="button"
                                    className="kick-rewards__button kick-rewards__button--danger"
                                    title="Borrar"
                                    disabled={busy}
                                    onClick={() => {
                                        if (window.confirm(`¿Borrar la recompensa «${reward.title}»?`)) {
                                            void send("DELETE", { id: reward.id }, "Recompensa borrada");
                                        }
                                    }}
                                >
                                    <Trash2 size={13} />
                                </button>
                            </li>
                        ))}
                    </ul>

                    {draft ? (
                        <form
                            className="kick-rewards__form"
                            onSubmit={event => {
                                event.preventDefault();
                                void save();
                            }}
                        >
                            <div className="kick-rewards__row">
                                <input
                                    className="panel-input panel-text"
                                    type="text"
                                    value={draft.title}
                                    maxLength={50}
                                    disabled={busy}
                                    placeholder="Nombre"
                                    aria-label="Nombre de la recompensa"
                                    onChange={event => setDraft({ ...draft, title: event.target.value })}
                                />
                                <input
                                    className="panel-input kick-rewards__cost"
                                    type="number"
                                    min={1}
                                    value={draft.cost}
                                    disabled={busy}
                                    aria-label="Coste en puntos"
                                    title="Coste en puntos"
                                    onChange={event => setDraft({ ...draft, cost: Math.max(1, Number(event.target.value) || 1) })}
                                />
                                <input
                                    className="kick-rewards__picker"
                                    type="color"
                                    value={draft.color || "#00e701"}
                                    disabled={busy}
                                    aria-label="Color"
                                    title="Color"
                                    onChange={event => setDraft({ ...draft, color: event.target.value })}
                                />
                            </div>

                            <textarea
                                className="panel-input panel-text"
                                rows={2}
                                value={draft.description}
                                maxLength={200}
                                disabled={busy}
                                placeholder="Descripción (opcional)"
                                aria-label="Descripción"
                                onChange={event => setDraft({ ...draft, description: event.target.value })}
                            />

                            <div className="kick-rewards__checks">
                                <label>
                                    <input
                                        type="checkbox"
                                        checked={draft.enabled}
                                        disabled={busy}
                                        onChange={event => setDraft({ ...draft, enabled: event.target.checked })}
                                    />
                                    Activada
                                </label>
                                <label>
                                    <input
                                        type="checkbox"
                                        checked={draft.userInput}
                                        disabled={busy}
                                        onChange={event => setDraft({ ...draft, userInput: event.target.checked })}
                                    />
                                    Pide un texto al canjearla
                                </label>
                                <label>
                                    <input
                                        type="checkbox"
                                        checked={draft.skipQueue}
                                        disabled={busy}
                                        onChange={event => setDraft({ ...draft, skipQueue: event.target.checked })}
                                    />
                                    Completar los canjes sola
                                </label>
                            </div>

                            <div className="kick-rewards__row">
                                <button
                                    type="submit"
                                    className="panel-button"
                                    disabled={busy || !draft.title.trim()}
                                >
                                    {draft.id ? "Guardar" : "Crear recompensa"}
                                </button>
                                <button
                                    type="button"
                                    className="panel-button"
                                    disabled={busy}
                                    onClick={() => setDraft(null)}
                                >
                                    Cancelar
                                </button>
                            </div>
                        </form>
                    ) : (
                        <div className="kick-rewards__row">
                            {rewards.length < MAX_REWARDS && (
                                <button
                                    type="button"
                                    className="panel-button"
                                    disabled={busy}
                                    onClick={() => setDraft({ ...EMPTY })}
                                >
                                    <Plus size={13} />
                                    Nueva recompensa
                                </button>
                            )}
                            <button
                                type="button"
                                className="panel-button"
                                onClick={() => openLink(data.link)}
                            >
                                Abrir el panel de Kick
                                <ExternalLink size={13} />
                            </button>
                            {twitch}
                        </div>
                    )}
                </>
            )}

            {(!data || data.needsReconnect) && twitch && <div className="kick-rewards__row">{twitch}</div>}
        </PanelSection>
    );
}
