// src/components/Accounts/ChannelOption.tsx

import { X } from "lucide-react";

import { t } from "@wavyn/core/i18n";
import type { Channel } from "@/shared/Profile";

interface Props {
    channel: Channel;
    tag?: string;
    active: boolean;
    disabled: boolean;
    onSelect?: (id: string) => void;
    onRemove?: (id: string) => void;
}

/** Un canal de una lista. Sin `onSelect` no se puede pulsar. */
export default function ChannelOption({
    channel: { id, name, avatarUrl },
    tag,
    active,
    disabled,
    onSelect,
    onRemove
}: Readonly<Props>) {
    const content = (
        <>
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
        </>
    );

    return (
        <li className={`channel-option ${active ? "channel-option--active" : ""}`}>
            {onSelect ? (
                <button
                    type="button"
                    className="channel-option__select"
                    aria-pressed={active}
                    disabled={disabled}
                    onClick={() => onSelect(id)}
                >
                    {content}
                </button>
            ) : (
                <div className="channel-option__select">{content}</div>
            )}

            {onRemove && (
                <button
                    type="button"
                    className="channel-option__remove"
                    aria-label={t("moderation.channelOption.removeFromTheList", { name })}
                    title={t("moderation.channelOption.removeFromTheList2")}
                    disabled={disabled}
                    onClick={() => onRemove(id)}
                >
                    <X size={13} />
                </button>
            )}
        </li>
    );
}
