// src/components/Accounts/ChannelList.tsx

import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

import ChannelPicker from "@/components/Accounts/ChannelPicker";
import SimpleIconComponent from "@/components/Icons/SimpleIconComponent";
import { PROVIDER_ICONS, providerStyle, signInUrl } from "@/lib/providers";
import { PLATFORM_LABELS, Platform } from "@/shared/Platform";
import type { Profile } from "@/shared/Profile";

interface Props {
    profile: Profile;
    onChange: (profile: Profile) => void;
    /** Lo que se muestra de cada plataforma junto al nombre (p. ej. el estado del chat). */
    status?: (platform: Platform) => ReactNode;
    /** Qué está fallando en cada plataforma. */
    problem?: (platform: Platform) => string | undefined;
}

/** Los canales que se pueden moderar en cada plataforma, para elegir uno. */
export default function ChannelList({ profile, onChange, status, problem }: Readonly<Props>) {
    return (
        <ul className="account-list">
            {Object.values(Platform).map(platform => {
                const channel = profile.channels[platform];
                const error = problem?.(platform);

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

                            <span>
                                {channel
                                    ? `Moderando ${channel.own ? "tu canal" : channel.name}`
                                    : "Vincula la cuenta para moderar su chat."}
                            </span>
                        </div>

                        {channel ? (
                            <ChannelPicker
                                platform={platform}
                                profile={profile}
                                onChange={onChange}
                            />
                        ) : (
                            <div className="account__actions">
                                <a
                                    href={signInUrl(platform)}
                                    className="panel-button"
                                >
                                    Vincular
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
