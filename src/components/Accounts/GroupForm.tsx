// src/components/Accounts/GroupForm.tsx

import { Plus, Save, X } from "lucide-react";
import { useId, useState } from "react";

import { t } from "@wavyn/core/i18n";
import ChannelOption from "@/components/Accounts/ChannelOption";
import SimpleIconComponent from "@wavyn/core/components/Icons/SimpleIconComponent";
import useModeratedChannels from "@/hooks/useModeratedChannels";
import { PROVIDER_ICONS, providerStyle } from "@/lib/providers";
import { PLATFORM_LABELS, Platform } from "@wavyn/core/shared/Platform";
import StableLabel from "@wavyn/core/components/ui/StableLabel";
import { type ChannelGroup, MAX_GROUP_NAME, MODERATED_PLATFORMS, type ModeratedPlatform, type Profile } from "@/shared/Profile";

type Selection = Partial<Record<ModeratedPlatform, string>>;

interface Props {
    profile: Profile;
    /** El que se edita; sin él, se crea uno. */
    group?: ChannelGroup;
    saving: boolean;
    onSave: (name: string, channels: Selection) => void;
    onCancel: () => void;
}

/** El nombre de un grupo y su canal en cada plataforma. */
export default function GroupForm({ profile, group, saving, onSave, onCancel }: Readonly<Props>) {
    const [name, setName] = useState(group?.name ?? "");
    const [selection, setSelection] = useState<Selection>(() =>
        Object.fromEntries(MODERATED_PLATFORMS.map(platform => [platform, group?.channels[platform]?.id]))
    );

    const nameId = useId();

    const linked = MODERATED_PLATFORMS.filter(platform => profile.accounts.some(({ provider }) => provider === platform));
    const chosen = linked.some(platform => selection[platform]);

    return (
        <form
            className="group-form"
            onSubmit={event => {
                event.preventDefault();
                if (name.trim() && chosen) onSave(name.trim(), selection);
            }}
        >
            <label htmlFor={nameId}>{t("kickRewardsSection.name")}</label>
            <input
                id={nameId}
                className="panel-input"
                value={name}
                maxLength={MAX_GROUP_NAME}
                placeholder={t("moderation.groupForm.forExampleTheStreamersName")}
                autoComplete="off"
                autoFocus
                disabled={saving}
                onChange={event => setName(event.target.value)}
            />

            {linked.map(platform => (
                <GroupChannel
                    key={platform}
                    platform={platform}
                    profile={profile}
                    group={group}
                    selected={selection[platform]}
                    disabled={saving}
                    onSelect={id => setSelection(current => ({ ...current, [platform]: id }))}
                />
            ))}

            <div className="group-form__actions">
                <button
                    type="button"
                    className="panel-button"
                    disabled={saving}
                    onClick={onCancel}
                >
                    <X size={14} />
                    {t("common.cancel")}
                </button>

                <button
                    type="submit"
                    className="panel-button panel-button--primary"
                    disabled={saving || !name.trim() || !chosen}
                >
                    <StableLabel
                        icon={group ? <Save size={14} /> : <Plus size={14} />}
                        options={[
                            group ? t("kickRewardsSection.save") : t("moderation.groupForm.createGroup"),
                            t("streamInfoSection.saving")
                        ]}
                        current={saving ? 1 : 0}
                    />
                </button>
            </div>
        </form>
    );
}

interface GroupChannelProps {
    platform: ModeratedPlatform;
    profile: Profile;
    group?: ChannelGroup;
    selected?: string;
    disabled: boolean;
    onSelect: (id: string | undefined) => void;
}

/** El canal del grupo en una plataforma, o ninguno: al pulsar el elegido, se quita. */
function GroupChannel({ platform, profile, group, selected, disabled, onSelect }: Readonly<GroupChannelProps>) {
    const moderated = useModeratedChannels(platform);

    const account = profile.accounts.find(({ provider }) => provider === platform);
    if (!account) return null;

    const own = { id: account.id, login: account.username, name: account.displayName, avatarUrl: account.avatarUrl };
    const listed = platform === Platform.Twitch ? moderated.channels : profile.savedChannels;
    // El que ya tenía el grupo, aunque ya no se modere o la lista no haya cargado.
    const current = group?.channels[platform];
    const missing = current && current.id !== own.id && !listed.some(({ id }) => id === current.id);

    const message =
        platform === Platform.Twitch
            ? moderated.message
            : profile.savedChannels.length === 0 && t("moderation.groupForm.addTheKickChannelsUnderChannels");

    return (
        <fieldset
            className="group-form__platform"
            style={providerStyle(platform)}
        >
            <legend>
                <SimpleIconComponent
                    icon={PROVIDER_ICONS[platform]}
                    size={13}
                />
                {PLATFORM_LABELS[platform]}
            </legend>

            <ul className="channel-picker__list">
                {[own, ...(missing ? [current] : []), ...listed].map(channel => (
                    <ChannelOption
                        key={channel.id}
                        channel={channel}
                        tag={channel.id === own.id ? t("moderation.channelPicker.yourChannel") : undefined}
                        active={channel.id === selected}
                        disabled={disabled}
                        onSelect={id => onSelect(id === selected ? undefined : id)}
                    />
                ))}
            </ul>

            {message && <p className="channel-picker__hint">{message}</p>}
        </fieldset>
    );
}
