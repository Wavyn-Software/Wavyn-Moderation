// src/components/Panel/PlatformTabs.tsx

import { type SimpleIcon, siKick, siTwitch, siYoutube } from "simple-icons";

import SimpleIconComponent from "@/components/Icons/SimpleIconComponent";

import { PLATFORM_LABELS, Platform } from "@/shared/Platform";

const ICONS: Record<Platform, SimpleIcon> = {
    [Platform.Twitch]: siTwitch,
    [Platform.Kick]: siKick,
    [Platform.YouTube]: siYoutube
};

interface Props {
    value: Platform;
    onChange: (platform: Platform) => void;
    platforms?: readonly Platform[];
    /** Plataformas visibles pero no seleccionables, con el motivo como tooltip. */
    disabled?: Partial<Record<Platform, string>>;
    /** Versión más baja, para barras secundarias. */
    compact?: boolean;
}

/**
 * Selector de una plataforma (Twitch, Kick, YouTube).
 */
export default function PlatformTabs({
    value,
    onChange,
    platforms = [Platform.Twitch, Platform.Kick, Platform.YouTube],
    disabled,
    compact = false
}: Readonly<Props>) {
    return (
        <div
            className={`panel-platforms ${compact ? "panel-platforms--compact" : ""}`}
            role="tablist"
        >
            {platforms.map(platform => (
                <button
                    key={platform}
                    type="button"
                    role="tab"
                    aria-selected={value === platform}
                    className={`panel-platform ${value === platform ? "panel-platform--active" : ""}`}
                    style={{ "--platform-color": `#${ICONS[platform].hex}` } as React.CSSProperties}
                    disabled={disabled?.[platform] !== undefined}
                    title={disabled?.[platform]}
                    onClick={() => onChange(platform)}
                >
                    <SimpleIconComponent
                        icon={ICONS[platform]}
                        size={compact ? 15 : 18}
                        color="currentColor"
                    />

                    <span>{PLATFORM_LABELS[platform]}</span>
                </button>
            ))}
        </div>
    );
}
