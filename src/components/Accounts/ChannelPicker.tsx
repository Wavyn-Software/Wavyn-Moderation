// src/components/Accounts/ChannelPicker.tsx

import { Plus, X } from "lucide-react";
import { useEffect, useState } from "react";

import { useToast } from "@/components/Toast/ToastContext";
import { apiRequest } from "@/lib/api";
import { PLATFORM_LABELS, Platform } from "@/shared/Platform";
import type { Channel, Profile } from "@/shared/Profile";

const PLACEHOLDERS: Record<Platform.Kick | Platform.YouTube, string> = {
    [Platform.Kick]: "Nombre o dirección del canal de Kick",
    [Platform.YouTube]: "@nombre o dirección del canal de YouTube"
};

interface Props {
    platform: Platform;
    profile: Profile;
    onChange: (profile: Profile) => void;
}

/**
 * Los canales que puede moderar la cuenta, para elegir cuál se modera. Twitch dice cuáles son; Kick y YouTube no, así que
 * se añaden una vez y quedan guardados.
 */
export default function ChannelPicker({ platform, profile, onChange }: Readonly<Props>) {
    const toast = useToast();
    const moderated = useModeratedChannels(platform);

    const [saving, setSaving] = useState(false);

    const selected = profile.channels[platform];
    const account = profile.accounts.find(({ provider }) => provider === platform);
    if (!selected || !account) return null;

    async function send(method: "POST" | "PUT" | "DELETE", body: Record<string, string>, errorTitle: string) {
        setSaving(true);

        try {
            onChange(await apiRequest<Profile>("/api/channels", { method, body: { platform, ...body } }));

            return true;
        } catch (error) {
            toast.error({ title: errorTitle, message: error instanceof Error ? error.message : "Inténtalo de nuevo." });

            return false;
        } finally {
            setSaving(false);
        }
    }

    const label = PLATFORM_LABELS[platform];
    const select = (id: string) => void send("PUT", { id }, `No se pudo cambiar el canal de ${label}`);

    const listed = platform === Platform.Twitch ? moderated.channels : profile.savedChannels[platform];
    // El elegido, aunque ya no se modere o la lista no haya cargado.
    const others = selected.own || listed.some(({ id }) => id === selected.id) ? listed : [selected, ...listed];

    return (
        <div className="channel-picker">
            <ul className="channel-picker__list">
                <ChannelOption
                    channel={{ id: "", login: account.username, name: account.displayName, avatarUrl: account.avatarUrl }}
                    tag="Tu canal"
                    active={selected.own}
                    disabled={saving}
                    onSelect={select}
                />

                {others.map(channel => (
                    <ChannelOption
                        key={channel.id}
                        channel={channel}
                        active={!selected.own && channel.id === selected.id}
                        disabled={saving}
                        onSelect={select}
                        onRemove={
                            platform === Platform.Twitch
                                ? undefined
                                : id => void send("DELETE", { id }, `No se pudo quitar el canal de ${label}`)
                        }
                    />
                ))}
            </ul>

            {platform === Platform.Twitch ? (
                moderated.message && <p className="channel-picker__hint">{moderated.message}</p>
            ) : (
                <AddChannel
                    placeholder={PLACEHOLDERS[platform]}
                    hint={`${label} no permite saber en qué canales eres moderador: añádelos una vez y quedarán guardados.`}
                    disabled={saving}
                    onAdd={value => send("POST", { value }, `No se pudo añadir el canal de ${label}`)}
                />
            )}
        </div>
    );
}

/** Los canales de Twitch que modera la cuenta, y qué decir mientras no hay ninguno. */
function useModeratedChannels(platform: Platform) {
    const [channels, setChannels] = useState<Channel[]>([]);
    const [message, setMessage] = useState("Buscando los canales que moderas...");

    useEffect(() => {
        if (platform !== Platform.Twitch) return;

        let closed = false;

        apiRequest<Channel[]>("/api/twitch/channels").then(
            result => {
                if (closed) return;

                setChannels(result);
                setMessage(result.length > 0 ? "" : "No eres moderador de ningún otro canal de Twitch.");
            },
            error => {
                console.warn("[Twitch] No se pudieron cargar los canales que moderas:", error);
                if (!closed)
                    setMessage("No se han podido cargar los canales que moderas. Recarga la página para intentarlo de nuevo.");
            }
        );

        return () => {
            closed = true;
        };
    }, [platform]);

    return { channels, message };
}

interface OptionProps {
    channel: Channel;
    tag?: string;
    active: boolean;
    disabled: boolean;
    onSelect: (id: string) => void;
    onRemove?: (id: string) => void;
}

function ChannelOption({ channel: { id, name, avatarUrl }, tag, active, disabled, onSelect, onRemove }: Readonly<OptionProps>) {
    return (
        <li className={`channel-option ${active ? "channel-option--active" : ""}`}>
            <button
                type="button"
                className="channel-option__select"
                aria-pressed={active}
                disabled={disabled}
                onClick={() => !active && onSelect(id)}
            >
                {avatarUrl ? (
                    <img
                        src={avatarUrl}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                    />
                ) : (
                    <span className="channel-option__initial">{name.charAt(0).toUpperCase()}</span>
                )}

                <span className="channel-option__name">{name}</span>
                {tag && <small>{tag}</small>}
            </button>

            {onRemove && (
                <button
                    type="button"
                    className="channel-option__remove"
                    aria-label={`Quitar ${name} de la lista`}
                    title="Quitar de la lista"
                    disabled={disabled}
                    onClick={() => onRemove(id)}
                >
                    <X size={13} />
                </button>
            )}
        </li>
    );
}

interface AddProps {
    placeholder: string;
    hint: string;
    disabled: boolean;
    onAdd: (value: string) => Promise<boolean>;
}

function AddChannel({ placeholder, hint, disabled, onAdd }: Readonly<AddProps>) {
    const [value, setValue] = useState("");

    return (
        <>
            <form
                className="channel-picker__add"
                onSubmit={event => {
                    event.preventDefault();
                    if (value.trim()) void onAdd(value.trim()).then(added => added && setValue(""));
                }}
            >
                <input
                    className="panel-input"
                    value={value}
                    maxLength={300}
                    placeholder={placeholder}
                    aria-label={placeholder}
                    disabled={disabled}
                    onChange={event => setValue(event.target.value)}
                />

                <button
                    type="submit"
                    className="panel-button"
                    disabled={disabled || !value.trim()}
                >
                    <Plus size={14} />
                    Añadir
                </button>
            </form>

            <p className="channel-picker__hint">{hint}</p>
        </>
    );
}
