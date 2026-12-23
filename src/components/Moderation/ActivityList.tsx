// src/components/Moderation/ActivityList.tsx

import { memo } from "react";

import PlatformBadge from "@wavyn/core/components/MultiChat/PlatformBadge";
import { ACTIVITY_ICONS } from "@/lib/eventIcons";
import type { Activity } from "@/shared/Activity";

const formatTime = (timestamp: number) => new Date(timestamp).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });

function ActivityList({ items }: Readonly<{ items: Activity[] }>) {
    return (
        <ul className="moderation-activity">
            {items.map(({ id, platform, kind, text, detail, timestamp }) => {
                const Icon = ACTIVITY_ICONS[kind];

                return (
                    <li
                        key={id}
                        className={`moderation-activity__item moderation-activity__item--${kind}`}
                    >
                        <span className="moderation-activity__icon">
                            <Icon size={14} />
                        </span>

                        <div className="moderation-activity__text">
                            <span>{text}</span>
                            {detail && <small>{detail}</small>}
                        </div>

                        <PlatformBadge platform={platform} />
                        <time>{formatTime(timestamp)}</time>
                    </li>
                );
            })}
        </ul>
    );
}

/** Con `memo`: no se vuelve a dibujar con cada mensaje del chat. */
export default memo(ActivityList);
