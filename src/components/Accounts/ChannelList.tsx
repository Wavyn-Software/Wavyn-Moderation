// src/components/Accounts/ChannelList.tsx

import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

import { t } from "@wavyn/core/i18n";
import ChannelPicker from "@/components/Accounts/ChannelPicker";
import SimpleIconComponent from "@wavyn/core/components/Icons/SimpleIconComponent";
import { PROVIDER_ICONS, providerStyle, signInUrl } from "@/lib/providers";
import { PLATFORM_LABELS, Platform } from "@wavyn/core/shared/Platform";
import { isModeratedPlatform, type Profile } from "@/shared/Profile";

interface Props {
    profile: Profile;
    onChange: (profile: Profile) => void;
    platforms?: readonly Platform[];
    /** Si se elige el canal que se modera o solo se listan. */
    selectable?: boolean;
    /** Lo que se muestra de cada plataforma junto al nombre (p. ej. el estado del chat). */
    status?: (platform: Platform) => ReactNode;
    /** Qué está fallando en cada plataforma. */
    problem?: (platform: Platform) => string | undefined;
}

/** El canal que se modera en cada plataforma. En Twitch y Kick se puede elegir; en YouTube es siempre el propio. */
export default function ChannelList({
    profile,
    onChange,
    platforms = Object.values(Platform),
    selectable = true,
    status,
    problem
}: Readonly<Props>) {
    return (
        <ul className="account-list">
            {platforms.map(platform => {
                const channel = profile.channels[platform];
                const error = problem?.(platform);

                let description = t("moderation.channelList.linkTheAccountToModerateIts");
                if (channel && !selectable) description = t("moderation.channelList.yourChannelAndTheOnesYou");
                else if (channel)
                    description = channel.own
                        ? t("moderation.channelList.moderatingOwn")
                        : t("moderation.channelList.moderating", { name: channel.name });

                return (
                    <li
                        key={platform}
                        className="account"
                        style={providerStyle(platform)}
                    >
                        <span className="account__icon">
                            <SimpleIconComponent
                                icon={PROVIDER_ICONS[platform]}
                                size={18}
                            />
                        </span>

                        <div className="account__info">
                            <strong>
                                {PLATFORM_LABELS[platform]}
                                {channel && status?.(platform)}
                            </strong>

                            <span>{description}</span>
                        </div>

                        {channel && isModeratedPlatform(platform) && (
                            <ChannelPicker
                                platform={platform}
                                profile={profile}
                                selectable={selectable}
                                onChange={onChange}
                            />
                        )}

                        {!channel && (
                            <div className="account__actions">
                                <a
                                    href={signInUrl(platform)}
                                    className="panel-button"
                                >
                                    {t("moderation.accountsSection.link")}
                                </a>
                            </div>
                        )}

                        {error && (
                            <p className="account__error">
                                <TriangleAlert size={13} />
                                <span>{error}</span>
                            </p>
                        )}
                    </li>
                );
            })}
        </ul>
    );
}
