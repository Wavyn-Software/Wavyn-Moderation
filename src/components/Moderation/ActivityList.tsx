// src/components/Moderation/ActivityList.tsx

import { Heart } from "lucide-react";
import { memo } from "react";

import { ActivityFeedDays, ActivityFeedItem } from "@wavyn/core/components/Activity/ActivityFeed";
import { CHAT_EVENT_COLORS, CHAT_EVENT_LABELS } from "@wavyn/core/lib/chat/chatEvents";

import { t } from "@wavyn/core/i18n";
import { ACTIVITY_ICONS } from "@/lib/eventIcons";
import type { Activity, ActivityKind } from "@/shared/Activity";

/** El color y el nombre de cada evento: los de los avisos del chat y, el de los seguidores, el de Wavyn - APP. */
const COLORS: Record<ActivityKind, string> = { ...CHAT_EVENT_COLORS, follow: "#548cff" };
const LABELS: Record<ActivityKind, string> = {
    ...CHAT_EVENT_LABELS,
    get follow() {
        return t("moderation.activityList.follow");
    }
};

/** Lo que ha pasado en el canal, por días, con el diseño de las listas de eventos de Wavyn-Core. */
function ActivityList({ items }: Readonly<{ items: Activity[] }>) {
    return (
        <div className="activity-feed">
            <ActivityFeedDays
                items={items}
                timeOf={item => item.timestamp}
                render={({ id, platform, kind, text, detail, timestamp }) => (
                    <ActivityFeedItem
                        key={id}
                        platform={platform}
                        icon={ACTIVITY_ICONS[kind] ?? Heart}
                        color={COLORS[kind]}
                        label={LABELS[kind]}
                        at={timestamp}
                        who={<strong>{text}</strong>}
                        whoTitle={text}
                        message={detail}
                    />
                )}
            />
        </div>
    );
}

/** Con `memo`: no se vuelve a dibujar con cada mensaje del chat. */
export default memo(ActivityList);
