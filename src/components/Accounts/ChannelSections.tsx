// src/components/Accounts/ChannelSections.tsx

import { Pencil } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import SimpleIconComponent from "@wavyn/core/components/Icons/SimpleIconComponent";
import { t } from "@wavyn/core/i18n";
import useModeratedChannels from "@/hooks/useModeratedChannels";
import { PROVIDER_ICONS, providerStyle, signInUrl } from "@/lib/providers";
import { channelTargetId, type LiveTarget } from "@/shared/Live";
import { PLATFORM_LABELS, Platform } from "@wavyn/core/shared/Platform";
import { type Channel, MODERATED_PLATFORMS, type ModeratedPlatform, type Profile } from "@/shared/Profile";

interface RowProps {
    to: string;
    name: string;
    avatarUrl?: string;
    live: boolean;
    /** La píldora azul junto al nombre: «Tu canal», «Por defecto». */
    tag?: string;
    /** Debajo del nombre. */
    children?: ReactNode;
}

function Row({ to, name, avatarUrl, live, tag, children }: Readonly<RowProps>) {
    return (
        <li>
            <Link
                to={to}
                className="channel-row"
            >
                {avatarUrl ? (
                    <img
                        src={avatarUrl}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                    />
                ) : (
                    <span className="channel-row__initial">{name.charAt(0).toUpperCase()}</span>
                )}

                <div className="channel-row__text">
                    <strong>{name}</strong>
                    {children}
                </div>

                {tag && <span className="channel-row__own">{tag}</span>}
                {live && <span className="channel-row__live">{t("moderation.channelSearchInput.live")}</span>}
            </Link>
        </li>
    );
}

interface SectionProps {
    title: string;
    icon?: ReactNode;
    /** A la derecha del título. */
    action?: ReactNode;
    children: ReactNode;
}

function Section({ title, icon, action, children }: Readonly<SectionProps>) {
    return (
        <section className="home-pages">
            <div className="home-pages-header channel-section__header">
                {icon}
                <h2>{title}</h2>
                {action && <div className="channel-section__action">{action}</div>}
            </div>

            {children}
        </section>
    );
}

interface Props {
    profile: Profile;
    /** Lo que está en directo; undefined hasta saberlo. */
    targets: LiveTarget[] | undefined;
}

/** Los canales que modera la cuenta en una plataforma, con el suyo el primero. */
function PlatformSection({ profile, targets, platform }: Readonly<Props & { platform: ModeratedPlatform }>) {
    const account = profile.accounts.find(({ provider }) => provider === platform);
    const moderated = useModeratedChannels(platform, account !== undefined);

    const own: Channel[] = account
        ? [{ id: account.id, login: account.username, name: account.displayName, avatarUrl: account.avatarUrl }]
        : [];
    const others = platform === Platform.Kick ? profile.savedChannels : moderated.channels;
    const label = PLATFORM_LABELS[platform];

    return (
        <Section
            title={label}
            icon={
                <span style={providerStyle(platform)}>
                    <SimpleIconComponent
                        icon={PROVIDER_ICONS[platform]}
                        size={16}
                    />
                </span>
            }
        >
            {!account && (
                <p className="group-empty">
                    <a href={signInUrl(platform)}>{t("moderation.sections.linkAccount", { platform: label })}</a>{" "}
                    {t("moderation.sections.linkAccountWhy")}
                </p>
            )}

            <ul className="channel-section__list">
                {[...own, ...others].map(({ id, name, avatarUrl }) => (
                    <Row
                        key={id}
                        to={`/moderate/${channelTargetId(platform, id)}`}
                        name={name}
                        avatarUrl={avatarUrl}
                        tag={id === account?.id ? t("moderation.channelPicker.yourChannel") : undefined}
                        live={targets?.some(({ streams }) => streams[platform]?.channel.id === id) ?? false}
                    />
                ))}
            </ul>

            {account && platform === Platform.Twitch && moderated.message && <p className="group-empty">{moderated.message}</p>}

            {account && platform === Platform.Kick && others.length === 0 && (
                <p className="group-empty">
                    {t("moderation.sections.kickList")} <Link to="/profile">{t("moderation.sections.kickAdd")}</Link>.
                </p>
            )}
        </Section>
    );
}

/** Todos los grupos y canales que modera la cuenta, estén o no en directo: cada uno abre su página de moderación. */
export default function ChannelSections({ profile, targets }: Readonly<Props>) {
    return (
        <div className="channel-sections">
            <Section
                title={t("moderation.channelSections.groups")}
                action={
                    <Link
                        to="/profile#grupos"
                        className="panel-button"
                    >
                        <Pencil size={14} />
                        {t("moderation.channelSections.editGroups")}
                    </Link>
                }
            >
                {profile.groups.length === 0 && (
                    <p className="group-empty">
                        {t("moderation.sections.noGroups")} <Link to="/profile">{t("moderation.sections.createGroup")}</Link>.
                    </p>
                )}

                <ul className="channel-section__list">
                    {profile.groups.map(({ id, name, channels, own }) => (
                        <Row
                            key={id}
                            to={`/moderate/${id}`}
                            name={name}
                            avatarUrl={channels.twitch?.avatarUrl ?? channels.kick?.avatarUrl}
                            tag={own ? t("moderation.channelSections.default") : undefined}
                            live={targets?.some(target => target.id === id) ?? false}
                        >
                            <div className="channel-row__platforms">
                                {MODERATED_PLATFORMS.map(
                                    platform =>
                                        channels[platform] && (
                                            <span
                                                key={platform}
                                                style={providerStyle(platform)}
                                                title={PLATFORM_LABELS[platform]}
                                            >
                                                <SimpleIconComponent
                                                    icon={PROVIDER_ICONS[platform]}
                                                    size={11}
                                                />
                                                {channels[platform].name}
                                            </span>
                                        )
                                )}
                            </div>
                        </Row>
                    ))}
                </ul>
            </Section>

            {MODERATED_PLATFORMS.map(platform => (
                <PlatformSection
                    key={platform}
                    platform={platform}
                    profile={profile}
                    targets={targets}
                />
            ))}
        </div>
    );
}
