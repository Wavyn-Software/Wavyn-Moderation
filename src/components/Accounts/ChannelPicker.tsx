// src/components/Accounts/ChannelPicker.tsx

import { Plus } from "lucide-react";
import { useState } from "react";

import { t } from "@wavyn/core/i18n";
import ChannelOption from "@/components/Accounts/ChannelOption";
import ChannelSearchInput from "@/components/Accounts/ChannelSearchInput";
import { useToast } from "@wavyn/core/toast/ToastContext";
import useModeratedChannels from "@/hooks/useModeratedChannels";
import { apiRequest } from "@wavyn/core/lib/api";
import { PLATFORM_LABELS, Platform } from "@wavyn/core/shared/Platform";
import StableLabel from "@wavyn/core/components/ui/StableLabel";
import type { Channel, ModeratedPlatform, Profile } from "@/shared/Profile";

interface Props {
    platform: ModeratedPlatform;
    profile: Profile;
    /** Sin elegir: solo la lista, con el canal propio marcado. */
    selectable: boolean;
    onChange: (profile: Profile) => void;
}

/**
 * Los canales que puede moderar la cuenta y, si se puede elegir, cuál se modera. Twitch dice cuáles son; Kick no, así que
 * se añaden una vez y quedan guardados.
 */
export default function ChannelPicker({ platform, profile, selectable, onChange }: Readonly<Props>) {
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
            toast.error({
                title: errorTitle,
                message: error instanceof Error ? error.message : t("moderation.channelPicker.tryAgain")
            });

            return false;
        } finally {
            setSaving(false);
        }
    }

    const label = PLATFORM_LABELS[platform];
    const select = (id: string) => {
        if (id !== (selected.own ? "" : selected.id))
            void send("PUT", { id }, t("moderation.channelPicker.couldntChangeTheChannel", { label }));
    };

    const listed = platform === Platform.Twitch ? moderated.channels : profile.savedChannels;
    // El elegido, aunque ya no se modere o la lista no haya cargado.
    const others = !selectable || selected.own || listed.some(({ id }) => id === selected.id) ? listed : [selected, ...listed];

    return (
        <div className="channel-picker">
            <ul className="channel-picker__list">
                <ChannelOption
                    channel={{ id: "", login: account.username, name: account.displayName, avatarUrl: account.avatarUrl }}
                    tag={t("moderation.channelPicker.yourChannel")}
                    active={!selectable || selected.own}
                    disabled={saving}
                    onSelect={selectable ? select : undefined}
                />

                {others.map(channel => (
                    <ChannelOption
                        key={channel.id}
                        channel={channel}
                        active={selectable && !selected.own && channel.id === selected.id}
                        disabled={saving}
                        onSelect={selectable ? select : undefined}
                        onRemove={
                            platform === Platform.Twitch
                                ? undefined
                                : id => void send("DELETE", { id }, t("moderation.channelPicker.couldntRemoveTheKickChannel"))
                        }
                    />
                ))}
            </ul>

            {platform === Platform.Twitch ? (
                moderated.message && <p className="channel-picker__hint">{moderated.message}</p>
            ) : (
                <AddChannel
                    added={profile.savedChannels}
                    disabled={saving}
                    onAdd={value => send("POST", { value }, t("moderation.channelPicker.couldntAddTheKickChannel"))}
                />
            )}
        </div>
    );
}

interface AddProps {
    added: Channel[];
    disabled: boolean;
    onAdd: (value: string) => Promise<boolean>;
}

/** Añade un canal de Kick a la lista. */
function AddChannel({ added, disabled, onAdd }: Readonly<AddProps>) {
    const [value, setValue] = useState("");
    const [adding, setAdding] = useState(false);

    async function add(channel: string) {
        setAdding(true);
        if (await onAdd(channel)) setValue("");
        setAdding(false);
    }

    return (
        <>
            <form
                className="channel-picker__add"
                onSubmit={event => {
                    event.preventDefault();
                    if (value.trim()) void add(value.trim());
                }}
            >
                <ChannelSearchInput
                    value={value}
                    placeholder={t("moderation.channelPicker.searchForAKickChannelOr")}
                    disabled={disabled}
                    added={added}
                    onChange={setValue}
                    onPick={({ login }) => {
                        setValue(login);
                        void add(login);
                    }}
                />

                <button
                    type="submit"
                    className="panel-button"
                    disabled={disabled || !value.trim()}
                >
                    <StableLabel
                        icon={<Plus size={14} />}
                        options={[t("moderation.channelPicker.add"), t("moderation.channelPicker.checking")]}
                        current={adding ? 1 : 0}
                    />
                </button>
            </form>

            <p className="channel-picker__hint">{t("moderation.channelPicker.kickDoesntProvideTheListOf")}</p>
        </>
    );
}
