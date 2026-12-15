// src/lib/eventIcons.ts

import { Award, Gift, Info, type LucideIcon, Megaphone, Sparkles, Star, Users } from "lucide-react";

import type { ChatEventKind } from "@/shared/ChatMessage";

/** Iconos de los avisos del chat, los mismos que en Wavyn - APP. */
export const CHAT_EVENT_ICONS: Record<ChatEventKind, LucideIcon> = {
    subscription: Star,
    resubscription: Star,
    gift: Gift,
    "community-gift": Gift,
    raid: Users,
    bits: Sparkles,
    kicks: Sparkles,
    redemption: Award,
    announcement: Megaphone,
    other: Info
};
