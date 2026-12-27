// src/lib/eventIcons.ts

import { Heart, type LucideIcon } from "lucide-react";

import type { ActivityKind } from "@/shared/Activity";
import { CHAT_EVENT_ICONS } from "@wavyn/core/lib/chat/chatEvents";

export const ACTIVITY_ICONS: Record<ActivityKind, LucideIcon> = {
    ...CHAT_EVENT_ICONS,
    follow: Heart
};
