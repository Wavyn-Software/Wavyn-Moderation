// src/components/MultiChat/StreamInfoSection.tsx

import { useCallback } from "react";

import CoreStreamInfoSection from "@wavyn/core/components/MultiChat/StreamInfoSection";
import type { StreamInfoChanges, StreamInfoPlatform } from "@wavyn/core/shared/StreamInfo";

import { t } from "@wavyn/core/i18n";
import { openPage } from "@wavyn/core/lib/platformPages";
import { loadStreamInfo, saveStreamInfo } from "@/services/StreamInfoService";
import type { Channels } from "@/shared/Profile";

/** El título y la categoría del directo (de Wavyn-Core) en los canales del chat. */
export default function StreamInfoSection({ channels }: Readonly<{ channels: Channels }>) {
    const channelKey = [channels.twitch?.id, channels.kick?.id, channels.youtube?.id].join(",");

    // `channels` cambia de objeto en cada render: se vuelve a leer solo si cambian los canales.
    const load = useCallback(() => loadStreamInfo(channels), [channelKey]);

    return (
        <CoreStreamInfoSection
            load={load}
            save={(platform: StreamInfoPlatform, changes: StreamInfoChanges) => saveStreamInfo(channels, platform, changes)}
            emptyText={t("moderation.streamInfoSection.linkTwitchKickOrYouTubeTo")}
            openLink={openPage}
        />
    );
}
