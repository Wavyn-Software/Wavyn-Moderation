// src/components/Moderation/AutoModModule.tsx

import { Check, X } from "lucide-react";

import { formatDate, t } from "@wavyn/core/i18n";
import { useAutoModDecision } from "@/components/MultiChat/useMultiChatActions";
import type { AutoModMessage } from "@wavyn/core/shared/AutoModMessage";

/** Las categorías de AutoMod en español; las que no estén, como las da Twitch. */
const CATEGORIES: Record<string, string> = {
    get aggressive() {
        return t("moderation.autoModModule.aggression");
    },
    get bullying() {
        return t("moderation.autoModModule.bullying");
    },
    get disability() {
        return t("moderation.autoModModule.disability");
    },
    get misogyny() {
        return t("moderation.autoModModule.misogyny");
    },
    get namecalling() {
        return t("moderation.autoModModule.nameCalling");
    },
    get profanity() {
        return t("moderation.autoModModule.profanity");
    },
    get racism() {
        return t("moderation.autoModModule.racism");
    },
    get sexual() {
        return t("moderation.autoModModule.sexualContent");
    },
    get sexwordsorphrases() {
        return t("moderation.autoModModule.sexualContent");
    },
    get swearing() {
        return t("moderation.autoModModule.profanity");
    }
};

interface Props {
    channelId: string;
    messages: AutoModMessage[];
    onResolved: (messageId: string) => void;
    /** Por qué no llegan los mensajes retenidos. */
    error?: string;
}

/** Los mensajes de Twitch que AutoMod ha retenido, para aprobarlos o rechazarlos. */
export default function AutoModModule({ channelId, messages, onResolved, error }: Readonly<Props>) {
    const { resolvingAutoModId, resolveAutoModMessage } = useAutoModDecision(channelId, onResolved);

    return (
        <div className="moderation-scroll">
            {error && <p className="moderation-notice">{error}</p>}

            {messages.length === 0 && !error && (
                <p className="moderation-empty">{t("moderation.autoModModule.messagesHeldByAutoModWillAppear")}</p>
            )}

            {messages.map(message => (
                <article
                    key={message.id}
                    className="moderation-held"
                >
                    <header>
                        <strong>{message.user.displayName}</strong>

                        {message.category && (
                            <span className="moderation-held__category">
                                {CATEGORIES[message.category.toLowerCase()] ?? message.category}
                                {message.level > 0 && ` · ${t("moderation.autoModModule.level", { level: message.level })}`}
                            </span>
                        )}

                        <time>{formatDate(new Date(message.heldAt), { hour: "2-digit", minute: "2-digit" })}</time>
                    </header>

                    <p>{message.message}</p>

                    <div className="multi-chat-panel__automod-actions">
                        <button
                            type="button"
                            disabled={resolvingAutoModId !== null}
                            onClick={() => void resolveAutoModMessage(message, "ALLOW")}
                        >
                            <Check size={14} /> {t("chatView.approve")}
                        </button>

                        <button
                            type="button"
                            disabled={resolvingAutoModId !== null}
                            onClick={() => void resolveAutoModMessage(message, "DENY")}
                        >
                            <X size={14} /> {t("chatView.deny")}
                        </button>
                    </div>
                </article>
            ))}
        </div>
    );
}
