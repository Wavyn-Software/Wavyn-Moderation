// src/components/Moderation/ModerationLogList.tsx

import { memo } from "react";

import PlatformBadge from "@wavyn/core/components/MultiChat/PlatformBadge";
import { describeEntry } from "@/lib/chat/moderationLog";
import { getModerationIcon } from "@/lib/eventIcons";
import type { ModerationEntry, RedemptionStatus } from "@/shared/ModerationLog";

const STATUS_LABELS: Record<RedemptionStatus, string> = { pending: "Pendiente", accepted: "Aceptada", rejected: "Rechazada" };

/** La hora y, si no ha sido hoy, el día. */
function formatTime(at: number) {
    const date = new Date(at);
    const time = date.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });

    return date.toDateString() === new Date().toDateString()
        ? time
        : `${date.toLocaleDateString("es-ES", { day: "numeric", month: "short" })}, ${time}`;
}

function ModerationLogList({ entries }: Readonly<{ entries: ModerationEntry[] }>) {
    return (
        <ul className="moderation-activity">
            {entries.map(entry => {
                const Icon = getModerationIcon(entry.action);

                return (
                    <li
                        key={entry.id}
                        className={`moderation-activity__item moderation-activity__item--${entry.action}`}
                    >
                        <span className="moderation-activity__icon">
                            <Icon size={14} />
                        </span>

                        <div className="moderation-activity__text">
                            <span>{describeEntry(entry)}</span>
                            {entry.detail && <small>{entry.detail}</small>}
                            {entry.status && (
                                <span className={`moderation-redemption-status moderation-redemption-status--${entry.status}`}>
                                    {STATUS_LABELS[entry.status]}
                                </span>
                            )}
                        </div>

                        <PlatformBadge platform={entry.platform} />
                        <time>{formatTime(entry.at)}</time>
                    </li>
                );
            })}
        </ul>
    );
}

/** Con `memo`: no se vuelve a dibujar con cada mensaje del chat. */
export default memo(ModerationLogList);
