// src/components/Accounts/GroupsSection.tsx

import { Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { t } from "@wavyn/core/i18n";
import GroupForm from "@/components/Accounts/GroupForm";
import SimpleIconComponent from "@wavyn/core/components/Icons/SimpleIconComponent";
import { useToast } from "@wavyn/core/toast/ToastContext";
import ConfirmModal from "@wavyn/core/components/ui/ConfirmModal";
import { apiRequest } from "@wavyn/core/lib/api";
import { PROVIDER_ICONS, providerStyle } from "@/lib/providers";
import { PLATFORM_LABELS } from "@wavyn/core/shared/Platform";
import { type ChannelGroup, MODERATED_PLATFORMS, type Profile } from "@/shared/Profile";

interface Props {
    profile: Profile;
    onChange: (profile: Profile) => void;
}

/** Los grupos de canales del perfil: crear, editar y eliminar. */
export default function GroupsSection({ profile, onChange }: Readonly<Props>) {
    const toast = useToast();

    /** El id del grupo que se edita, o `new`. */
    const [editing, setEditing] = useState<string | null>(null);
    const [removing, setRemoving] = useState<ChannelGroup | null>(null);
    const [saving, setSaving] = useState(false);

    // Desde «Editar grupos» del inicio (/profile#grupos), se baja hasta aquí
    const sectionRef = useRef<HTMLElement>(null);
    useEffect(() => {
        if (window.location.hash === "#grupos") sectionRef.current?.scrollIntoView({ block: "start" });
    }, []);

    async function send(method: "POST" | "PUT" | "DELETE", body: unknown, errorTitle: string) {
        setSaving(true);

        try {
            onChange(await apiRequest<Profile>("/api/groups", { method, body }));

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

    const form = (group?: ChannelGroup) => (
        <GroupForm
            profile={profile}
            group={group}
            saving={saving}
            onCancel={() => setEditing(null)}
            onSave={async (name, channels) => {
                const saved = group
                    ? await send("PUT", { id: group.id, name, channels }, t("moderation.groupsSection.couldntSaveTheGroup"))
                    : await send("POST", { name, channels }, t("moderation.groupsSection.couldntCreateTheGroup"));

                if (saved) setEditing(null);
            }}
        />
    );

    const canCreate = MODERATED_PLATFORMS.some(platform => profile.channels[platform]);

    return (
        <section
            ref={sectionRef}
            id="grupos"
            className="home-pages"
        >
            <div className="home-pages-header home-pages-header--actions">
                <div>
                    <h2>{t("moderation.channelSections.groups")}</h2>
                    <p>{t("moderation.groupsSection.theyBringTogetherTheChannelsOf")}</p>
                </div>

                <button
                    type="button"
                    className="panel-button"
                    disabled={!canCreate || editing !== null}
                    onClick={() => setEditing("new")}
                >
                    <Plus size={14} />
                    {t("moderation.groupsSection.newGroup")}
                </button>
            </div>

            {editing === "new" && form()}

            {profile.groups.every(group => group.own) && editing !== "new" && (
                <p className="group-empty">
                    {canCreate ? t("moderation.sections.noGroups") : t("moderation.groupsSection.linkYourTwitchOrKickAccount")}
                </p>
            )}

            <ul className="account-list">
                {profile.groups.map(group => (
                    <li
                        key={group.id}
                        className="group"
                    >
                        {editing === group.id ? (
                            form(group)
                        ) : (
                            <>
                                <div className="group__info">
                                    <div className="group__title">
                                        <strong>{group.name}</strong>
                                        {group.own && (
                                            <span className="group__pill">{t("moderation.channelSections.default")}</span>
                                        )}
                                    </div>
                                    {group.own && (
                                        <span className="group__note">
                                            {t("moderation.groupsSection.withYourLinkedAccountsItUpdates")}
                                        </span>
                                    )}

                                    <ul className="group__channels">
                                        {MODERATED_PLATFORMS.map(platform => {
                                            const channel = group.channels[platform];

                                            return (
                                                channel && (
                                                    <li
                                                        key={platform}
                                                        style={providerStyle(platform)}
                                                        title={t("moderation.groups.channelOn", {
                                                            channel: channel.name,
                                                            platform: PLATFORM_LABELS[platform]
                                                        })}
                                                    >
                                                        <SimpleIconComponent
                                                            icon={PROVIDER_ICONS[platform]}
                                                            size={12}
                                                        />
                                                        <span>{channel.name}</span>
                                                    </li>
                                                )
                                            );
                                        })}
                                    </ul>
                                </div>

                                {!group.own && (
                                    <div className="group__actions">
                                        <button
                                            type="button"
                                            className="panel-button"
                                            aria-label={t("moderation.groupsSection.edit", { name: group.name })}
                                            disabled={editing !== null}
                                            onClick={() => setEditing(group.id)}
                                        >
                                            <Pencil size={14} />
                                            <span>{t("kickRewardsSection.edit")}</span>
                                        </button>

                                        <button
                                            type="button"
                                            className="panel-button panel-button--danger"
                                            aria-label={t("moderation.groupsSection.delete", { name: group.name })}
                                            disabled={editing !== null}
                                            onClick={() => setRemoving(group)}
                                        >
                                            <Trash2 size={14} />
                                            <span>{t("common.delete")}</span>
                                        </button>
                                    </div>
                                )}
                            </>
                        )}
                    </li>
                ))}
            </ul>

            <ConfirmModal
                open={removing !== null}
                title={t("moderation.groupsSection.deleteGroup")}
                message={t("moderation.groupsSection.theGroupWillBeDeletedThe", { value: removing?.name ?? "" })}
                loading={saving}
                onConfirm={() =>
                    void send("DELETE", { id: removing?.id }, t("moderation.groupsSection.couldntDeleteTheGroup")).then(() =>
                        setRemoving(null)
                    )
                }
                onCancel={() => setRemoving(null)}
            />
        </section>
    );
}
