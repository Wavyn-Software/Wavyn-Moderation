// src/components/MultiChat/SourceLogo.tsx

import useImageColor from "@wavyn/core/hooks/useImageColor";
import { PROVIDER_ICONS } from "@/lib/providers";
import type { ChatMessage } from "@wavyn/core/shared/ChatMessage";

interface Props {
    platform: ChatMessage["platform"];
    source: NonNullable<ChatMessage["source"]>;
}

/** El logo del canal del que viene el mensaje durante un chat compartido, con el borde de su color. */
export default function SourceLogo({ platform, source }: Readonly<Props>) {
    const { displayName, profileImageUrl } = source;
    const color = useImageColor(profileImageUrl, `#${PROVIDER_ICONS[platform].hex}`);

    return (
        <span
            className="multi-chat-panel__source"
            style={{ borderColor: color }}
        >
            {profileImageUrl ? (
                <img
                    src={profileImageUrl}
                    alt={displayName}
                />
            ) : (
                displayName.charAt(0).toUpperCase()
            )}
        </span>
    );
}
