// src/components/Accounts/LiveSection.tsx

import { Eye, Radio } from "lucide-react";
import { Link } from "react-router";

import PlatformBadge from "@wavyn/core/components/MultiChat/PlatformBadge";
import { formatNumber, t } from "@wavyn/core/i18n";
import type useLiveTargets from "@/hooks/useLiveTargets";
import type { LiveTarget } from "@/shared/Live";
import { PLATFORM_LABELS } from "@wavyn/core/shared/Platform";
import { MODERATED_PLATFORMS } from "@/shared/Profile";

function LiveCard({ target }: Readonly<{ target: LiveTarget }>) {
    const platforms = MODERATED_PLATFORMS.filter(platform => target.streams[platform]);
    const streams = platforms.flatMap(platform => target.streams[platform] ?? []);
    // En un grupo, los datos del directo con más espectadores.
    const main = streams.reduce((best, stream) => (stream.viewers > best.viewers ? stream : best));
    const viewers = streams.reduce((total, stream) => total + stream.viewers, 0);

    return (
        <Link
            to={`/moderate/${target.id}`}
            className="live-card"
            aria-label={t("moderation.liveSection.moderateLiveOn", {
                name: target.name,
                channels: platforms.map(platform => PLATFORM_LABELS[platform]).join(t("moderation.and"))
            })}
        >
            <div className="live-card__thumbnail">
                {main.thumbnailUrl && (
                    <img
                        src={main.thumbnailUrl}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                    />
                )}

                <span className="live-card__live">{t("moderation.channelSearchInput.live")}</span>

                <span className="live-card__viewers">
                    <Eye size={12} />
                    {formatNumber(viewers)}
                </span>
            </div>

            <div className="live-card__info">
                {target.avatarUrl && (
                    <img
                        src={target.avatarUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                    />
                )}

                <div className="live-card__text">
                    <div className="live-card__name">
                        <strong>{target.name}</strong>
                        {target.own && <span className="live-card__own">{t("moderation.channelPicker.yourChannel")}</span>}
                    </div>

                    <p title={main.title}>{main.title || t("streamInfoSection.untitled")}</p>
                    {main.category && <small>{main.category}</small>}
                </div>

                <div className="live-card__platforms">
                    {platforms.map(platform => (
                        <PlatformBadge
                            key={platform}
                            platform={platform}
                        />
                    ))}
                </div>
            </div>
        </Link>
    );
}

/** Los canales que modera la cuenta y están en directo ahora: cada uno abre su página de moderación. */
export default function LiveSection({ targets, errors }: Readonly<ReturnType<typeof useLiveTargets>>) {
    return (
        <section
            className="live-section"
            aria-busy={!targets}
        >
            <h2>{t("moderation.channelSearchInput.live")}</h2>

            {errors.map(error => (
                <p
                    key={error}
                    className="moderation-notice"
                >
                    {error}
                </p>
            ))}

            {targets && targets.length > 0 ? (
                <div className="live-grid">
                    {targets.map(target => (
                        <LiveCard
                            key={target.id}
                            target={target}
                        />
                    ))}
                </div>
            ) : (
                <div className="live-empty">
                    <Radio size={20} />
                    <p>
                        {targets
                            ? t("moderation.liveSection.noneOfTheChannelsYouModerate")
                            : t("moderation.liveSection.lookingForStreams")}
                    </p>
                </div>
            )}
        </section>
    );
}
