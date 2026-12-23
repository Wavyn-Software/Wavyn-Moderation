// src/components/MultiChat/PlatformBadge.tsx

import { type SimpleIcon, siKick, siTwitch, siYoutube } from "simple-icons";

import SimpleIconComponent from "@wavyn/core/components/Icons/SimpleIconComponent";

import { Platform } from "@wavyn/core/shared/Platform";

const BADGES: Partial<Record<Platform, { icon: SimpleIcon; background: string; color: string }>> = {
    [Platform.Twitch]: { icon: siTwitch, background: `#${siTwitch.hex}`, color: "#ffffff" },
    [Platform.Kick]: { icon: siKick, background: "#000000", color: `#${siKick.hex}` },
    [Platform.YouTube]: { icon: siYoutube, background: `#${siYoutube.hex}`, color: "#ffffff" }
};

export default function PlatformBadge({ platform }: Readonly<{ platform: Platform }>) {
    const badge = BADGES[platform];

    if (!badge) {
        return null;
    }

    return (
        <div
            className="multi-chat-panel__platform-badge"
            style={{ backgroundColor: badge.background }}
        >
            <SimpleIconComponent
                icon={badge.icon}
                color={badge.color}
                size={15}
            />
        </div>
    );
}
