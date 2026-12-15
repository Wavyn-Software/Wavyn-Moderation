// src/lib/chat/platforms.ts

import { type SimpleIcon, siKick, siTwitch, siYoutube } from "simple-icons";

import type { ChatPlatformKey } from "@/lib/chat/fragments";

export interface ChatPlatformInfo {
    key: ChatPlatformKey;
    icon: SimpleIcon;
    color: string;
}

export const CHAT_PLATFORMS: readonly ChatPlatformInfo[] = [
    { key: "Twitch", icon: siTwitch, color: `#${siTwitch.hex}` },
    { key: "Kick", icon: siKick, color: `#${siKick.hex}` },
    { key: "YouTube", icon: siYoutube, color: `#${siYoutube.hex}` }
];

export function platformColorStyle(color: string) {
    return { "--platform-color": color } as React.CSSProperties;
}
