// src/lib/eventIcons.ts

import {
    AlertTriangle,
    Award,
    Ban,
    Check,
    Clock,
    Gift,
    Heart,
    Info,
    type LucideIcon,
    Megaphone,
    Shield,
    SlidersHorizontal,
    Sparkles,
    Star,
    Trash2,
    UserCheck,
    UserCog,
    Users,
    X
} from "lucide-react";

import type { ActivityKind } from "@/shared/Activity";
import type { ChatEventKind } from "@wavyn/core/shared/ChatMessage";
import type { ModerationLogAction } from "@/shared/ModerationLog";
import { CHAT_EVENT_ICONS } from "@wavyn/core/lib/chat/chatEvents";

export const ACTIVITY_ICONS: Record<ActivityKind, LucideIcon> = {
    ...CHAT_EVENT_ICONS,
    follow: Heart
};

const MODERATION_ICONS: Partial<Record<ModerationLogAction, LucideIcon>> = {
    ban: Ban,
    timeout: Clock,
    unban: UserCheck,
    untimeout: UserCheck,
    approve_unban_request: UserCheck,
    deny_unban_request: Ban,
    warn: AlertTriangle,
    delete: Trash2,
    clear: Trash2,
    automod_allow: Check,
    automod_deny: X,
    mod: UserCog,
    unmod: UserCog,
    vip: UserCog,
    unvip: UserCog,
    shield: Shield,
    shieldoff: Shield,
    raid: Users,
    unraid: Users,
    redemption: Award
};

/** El icono de una acción de moderación; el resto son ajustes del canal. */
export const getModerationIcon = (action: ModerationLogAction): LucideIcon => MODERATION_ICONS[action] ?? SlidersHorizontal;
