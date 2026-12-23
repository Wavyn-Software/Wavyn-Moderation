// src/components/Moderation/ChatModesModule.tsx

import { ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";

import SimpleIconComponent from "@wavyn/core/components/Icons/SimpleIconComponent";
import { useToast } from "@wavyn/core/toast/ToastContext";
import ConfirmModal from "@wavyn/core/components/ui/ConfirmModal";
import Select from "@wavyn/core/components/ui/Select";
import { ApiError, apiRequest } from "@wavyn/core/lib/api";
import { formatDuration } from "@wavyn/core/lib/chat/userCard";
import { PROVIDER_ICONS, providerStyle, signInUrl } from "@/lib/providers";
import type { ChatModes } from "@wavyn/core/shared/ChatModes";
import { PLATFORM_LABELS, Platform } from "@wavyn/core/shared/Platform";
import type { Channel, ModeratedPlatform } from "@/shared/Profile";

const SLOW_OPTIONS = [3, 5, 10, 20, 30, 60, 120];
const DEFAULT_SLOW = 30;

/** Minutos que hay que llevar siguiendo el canal. */
const FOLLOWER_OPTIONS = [0, 10, 30, 60, 1440, 10_080, 43_200, 129_600];
const DEFAULT_FOLLOWERS = 10;

const formatFollowers = (minutes: number) => (minutes === 0 ? "Todos" : formatDuration(minutes * 60));

/** Las opciones con la que está puesta, aunque se haya elegido en otro sitio. */
const withCurrent = (options: number[], value: number) =>
    options.includes(value) ? options : [...options, value].sort((a, b) => a - b);

interface Limit {
    label: string;
    value: number;
    options: number[];
    format: (value: number) => string;
    onChange: (value: number) => void;
}

interface ModeProps {
    label: string;
    hint: string;
    active: boolean;
    disabled: boolean;
    onToggle: (active: boolean) => void;
    /** El tiempo del modo, si está activado. */
    limit?: Limit | null;
}

function Mode({ label, hint, active, disabled, onToggle, limit }: Readonly<ModeProps>) {
    return (
        <div className="moderation-mode">
            <label className={`panel-switch ${disabled ? "panel-switch--disabled" : ""}`}>
                <input
                    type="checkbox"
                    role="switch"
                    checked={active}
                    disabled={disabled}
                    onChange={({ target }) => onToggle(target.checked)}
                />
                <span className="panel-switch__track" />

                <span className="moderation-mode__text">
                    <strong>{label}</strong>
                    <small>{hint}</small>
                </span>
            </label>

            {limit && (
                <Select
                    size="sm"
                    label={limit.label}
                    disabled={disabled}
                    value={limit.value}
                    options={withCurrent(limit.options, limit.value).map(value => ({ value, label: limit.format(value) }))}
                    onChange={limit.onChange}
                />
            )}
        </div>
    );
}

/** El título de la columna de una plataforma (también en los módulos de desbaneos y términos bloqueados). */
export function ColumnTitle({ platform }: Readonly<{ platform: ModeratedPlatform }>) {
    return (
        <h3 style={providerStyle(platform)}>
            <SimpleIconComponent
                icon={PROVIDER_ICONS[platform]}
                color="currentColor"
                size={14}
            />
            {PLATFORM_LABELS[platform]}
        </h3>
    );
}

interface Props {
    channelId: string;
    /** Null si no se está leyendo el chat. */
    modes: ChatModes | null;
    onChange: (modes: Partial<ChatModes>) => void;
    /** El último aviso del modo escudo. */
    shield: boolean | null;
    /** El canal de Kick, si se emite también ahí. */
    kick: Channel | null;
}

/**
 * Los modos del chat de Twitch: se ven y se cambian, los haya puesto quien los haya puesto. Con Kick, una columna para cada
 * plataforma: su API no deja ver ni cambiar los suyos, así que se abre su chat, donde los cambian los moderadores.
 */
export default function ChatModesModule({ channelId, modes, onChange, shield: announced, kick }: Readonly<Props>) {
    const toast = useToast();

    const [shield, setShield] = useState<boolean | null>(null);
    /** Por qué no se pueden cambiar. */
    const [problem, setProblem] = useState<{ message: string; reconnect: boolean } | null>(null);
    const [saving, setSaving] = useState(false);
    const [confirming, setConfirming] = useState(false);

    useEffect(() => {
        let active = true;

        apiRequest<{ shield: boolean }>(`/api/twitch/chat-modes?channelId=${channelId}`).then(
            result => {
                if (active) setShield(current => current ?? result.shield);
            },
            (error: unknown) => {
                if (!active) return;

                setProblem({
                    message: error instanceof Error ? error.message : "No se ha podido consultar el modo escudo.",
                    reconnect: error instanceof ApiError && error.status === 409
                });
            }
        );

        return () => {
            active = false;
        };
    }, [channelId]);

    useEffect(() => {
        if (announced !== null) setShield(announced);
    }, [announced]);

    async function update(change: Partial<ChatModes> | { shield: boolean }) {
        setSaving(true);

        try {
            await apiRequest("/api/twitch/chat-modes", { method: "PUT", body: { channelId, ...change } });

            if ("shield" in change) setShield(change.shield);
            else onChange(change);
        } catch (error) {
            console.error("[Moderación] Error cambiando los modos del chat:", error);

            toast.error({
                title: "No se pudo cambiar el modo del chat",
                message: error instanceof Error ? error.message : "Error de Twitch."
            });
        } finally {
            setSaving(false);
            setConfirming(false);
        }
    }

    const { slow = null, followers = null, subscribers = false, emotes = false, unique = false } = modes ?? {};
    const disabled = saving || modes === null || problem?.reconnect === true;

    return (
        <div className="moderation-scroll">
            {problem && (
                <p className="moderation-notice">
                    {problem.reconnect ? (
                        <>
                            Para cambiar los modos del chat, <a href={signInUrl(Platform.Twitch)}>vuelve a conectar tu cuenta</a>{" "}
                            de Twitch.
                        </>
                    ) : (
                        problem.message
                    )}
                </p>
            )}

            <div className="moderation-modes">
                <section>
                    {kick && <ColumnTitle platform={Platform.Twitch} />}

                    <Mode
                        label="Modo lento"
                        hint="Espera entre los mensajes de cada usuario"
                        active={slow !== null}
                        disabled={disabled}
                        onToggle={active => void update({ slow: active ? DEFAULT_SLOW : null })}
                        limit={
                            slow === null
                                ? null
                                : {
                                      label: "Espera entre mensajes",
                                      value: slow,
                                      options: SLOW_OPTIONS,
                                      format: formatDuration,
                                      onChange: value => void update({ slow: value })
                                  }
                        }
                    />

                    <Mode
                        label="Solo seguidores"
                        hint="Según el tiempo que lleven siguiendo el canal"
                        active={followers !== null}
                        disabled={disabled}
                        onToggle={active => void update({ followers: active ? DEFAULT_FOLLOWERS : null })}
                        limit={
                            followers === null
                                ? null
                                : {
                                      label: "Tiempo que llevan siguiendo el canal",
                                      value: followers,
                                      options: FOLLOWER_OPTIONS,
                                      format: formatFollowers,
                                      onChange: value => void update({ followers: value })
                                  }
                        }
                    />

                    <Mode
                        label="Solo suscriptores"
                        hint="Los demás no pueden escribir"
                        active={subscribers}
                        disabled={disabled}
                        onToggle={value => void update({ subscribers: value })}
                    />

                    <Mode
                        label="Solo emotes"
                        hint="Los mensajes no pueden llevar texto"
                        active={emotes}
                        disabled={disabled}
                        onToggle={value => void update({ emotes: value })}
                    />

                    <Mode
                        label="Mensajes únicos"
                        hint="No deja repetir el mismo mensaje"
                        active={unique}
                        disabled={disabled}
                        onToggle={value => void update({ unique: value })}
                    />

                    <Mode
                        label="Modo escudo"
                        hint="Las restricciones que haya preparado el canal"
                        active={shield ?? false}
                        disabled={saving || shield === null}
                        onToggle={active => (active ? setConfirming(true) : void update({ shield: false }))}
                    />
                </section>

                {kick && (
                    <section>
                        <ColumnTitle platform={Platform.Kick} />

                        <p>Los modos de Kick se cambian en su propio chat.</p>

                        <button
                            type="button"
                            className="panel-button"
                            onClick={() =>
                                window.open(
                                    `https://kick.com/popout/${encodeURIComponent(kick.login)}/chat`,
                                    "wavyn-kick-chat",
                                    "popup,width=460,height=760"
                                )
                            }
                        >
                            Abrir el chat de Kick
                            <ExternalLink size={13} />
                        </button>
                    </section>
                )}
            </div>

            <ConfirmModal
                open={confirming}
                title="Activar el modo escudo"
                message="Se aplicarán a todo el chat las restricciones que el canal tenga preparadas en Twitch, hasta que se desactive."
                confirmText="Activar"
                loadingText="Activando..."
                loading={saving}
                onConfirm={() => void update({ shield: true })}
                onCancel={() => setConfirming(false)}
            />
        </div>
    );
}
