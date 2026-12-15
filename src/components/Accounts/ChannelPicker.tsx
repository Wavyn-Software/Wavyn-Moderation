// src/components/Accounts/ChannelPicker.tsx

import { Check, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";

import { useToast } from "@/components/Toast/ToastContext";
import Select from "@/components/ui/Select";
import { apiRequest } from "@/lib/api";
import { PLATFORM_LABELS, Platform } from "@/shared/Platform";
import type { Channel, Profile, SelectedChannel } from "@/shared/Profile";

const PLACEHOLDERS: Record<Platform.Kick | Platform.YouTube, string> = {
    [Platform.Kick]: "Nombre del canal de Kick",
    [Platform.YouTube]: "Dirección del directo de YouTube"
};

interface Props {
    platform: Platform;
    channel: SelectedChannel;
    onChange: (profile: Profile) => void;
}

/**
 * Elige el canal que se modera. Twitch dice cuáles modera la cuenta; Kick y YouTube no, así que se escribe el nombre o
 * la dirección.
 */
export default function ChannelPicker({ platform, channel, onChange }: Readonly<Props>) {
    const toast = useToast();

    const [saving, setSaving] = useState(false);

    async function save(value: string) {
        setSaving(true);

        try {
            onChange(await apiRequest<Profile>("/api/channels", { method: "PUT", body: { platform, value } }));

            return true;
        } catch (error) {
            toast.error({
                title: `No se pudo cambiar el canal de ${PLATFORM_LABELS[platform]}`,
                message: error instanceof Error ? error.message : "Error al cambiar el canal."
            });

            return false;
        } finally {
            setSaving(false);
        }
    }

    return platform === Platform.Twitch ? (
        <TwitchPicker
            channel={channel}
            saving={saving}
            onSave={save}
        />
    ) : (
        <TextPicker
            platform={platform}
            channel={channel}
            saving={saving}
            onSave={save}
        />
    );
}

interface PickerProps {
    channel: SelectedChannel;
    saving: boolean;
    /** Sin valor, el canal de la propia cuenta. */
    onSave: (value: string) => Promise<boolean>;
}

function TwitchPicker({ channel, saving, onSave }: Readonly<PickerProps>) {
    const [moderated, setModerated] = useState<Channel[]>([]);

    useEffect(() => {
        apiRequest<Channel[]>("/api/twitch/channels").then(setModerated, error =>
            console.warn("[Twitch] No se pudieron cargar los canales que moderas:", error)
        );
    }, []);

    // El elegido, aunque ya no se modere o la lista no haya cargado.
    const others = channel.own || moderated.some(item => item.id === channel.id) ? moderated : [channel, ...moderated];

    return (
        <Select
            value={channel.own ? "" : channel.id}
            disabled={saving}
            options={[{ value: "", label: "Mi canal" }, ...others.map(({ id, name }) => ({ value: id, label: name }))]}
            onChange={value => void onSave(value)}
        />
    );
}

function TextPicker({ platform, channel, saving, onSave }: Readonly<PickerProps & { platform: Platform.Kick | Platform.YouTube }>) {
    const [value, setValue] = useState("");

    return (
        <form
            className="channel-picker"
            onSubmit={event => {
                event.preventDefault();
                if (value.trim()) void onSave(value.trim()).then(saved => saved && setValue(""));
            }}
        >
            <input
                className="panel-input"
                value={value}
                maxLength={300}
                placeholder={PLACEHOLDERS[platform]}
                aria-label={PLACEHOLDERS[platform]}
                disabled={saving}
                onChange={event => setValue(event.target.value)}
            />

            <button
                type="submit"
                className="panel-button"
                disabled={saving || !value.trim()}
            >
                <Check size={14} />
                Usar
            </button>

            {!channel.own && (
                <button
                    type="button"
                    className="panel-button"
                    disabled={saving}
                    title={platform === Platform.YouTube ? "Volver al directo de tu canal" : "Volver a tu canal"}
                    onClick={() => void onSave("")}
                >
                    <Undo2 size={14} />
                    El mío
                </button>
            )}
        </form>
    );
}
