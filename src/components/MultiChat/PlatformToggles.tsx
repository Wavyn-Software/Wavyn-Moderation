// src/components/MultiChat/PlatformToggles.tsx

import SimpleIconComponent from "@wavyn/core/components/Icons/SimpleIconComponent";
import { t } from "@wavyn/core/i18n";
import type { EnabledPlatforms } from "@/hooks/useEnabledPlatforms";
import type { ChatStatuses } from "@/hooks/useLiveChat";
import type { ChatState } from "@/lib/chat/connection";
import { PROVIDER_ICONS, providerStyle } from "@/lib/providers";
import { PLATFORM_LABELS, type Platform } from "@wavyn/core/shared/Platform";

export const STATE_LABELS: Record<ChatState, string> = {
    get connecting() {
        return t("moderation.platformToggles.connecting");
    },
    get online() {
        return t("moderation.platformToggles.connected");
    },
    get offline() {
        return t("moderation.moderationPage.offline");
    },
    error: "Error"
};

interface Props {
    platforms: Platform[];
    enabled: EnabledPlatforms;
    statuses: ChatStatuses;
    onChange: (platform: Platform, enabled: boolean) => void;
}

/** Un botón por plataforma, con el estado de su chat, para mostrarlo u ocultarlo. */
export default function PlatformToggles({ platforms, enabled, statuses, onChange }: Readonly<Props>) {
    return platforms.map(platform => {
        const status = statuses[platform];

        return (
            <button
                key={platform}
                type="button"
                className={`chat-platform ${enabled[platform] ? "chat-platform--active" : ""}`}
                style={providerStyle(platform)}
                aria-pressed={enabled[platform]}
                aria-label={t("moderation.platformToggles.chat", { value: PLATFORM_LABELS[platform] })}
                title={`${PLATFORM_LABELS[platform]}: ${status ? (status.error ?? STATE_LABELS[status.state]) : t("moderation.platformToggles.hidden")}`}
                onClick={() => onChange(platform, !enabled[platform])}
            >
                <SimpleIconComponent
                    icon={PROVIDER_ICONS[platform]}
                    color="currentColor"
                    size={15}
                />
                {status && <span className={`chat-platform__dot chat-platform__dot--${status.state}`} />}
            </button>
        );
    });
}
