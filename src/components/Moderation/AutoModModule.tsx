// src/components/Moderation/AutoModModule.tsx

import { Check, X } from "lucide-react";

import { useAutoModDecision } from "@/components/MultiChat/useMultiChatActions";
import type { AutoModMessage } from "@wavyn/core/shared/AutoModMessage";

/** Las categorías de AutoMod en español; las que no estén, como las da Twitch. */
const CATEGORIES: Record<string, string> = {
    aggressive: "Agresividad",
    bullying: "Acoso",
    disability: "Discapacidad",
    misogyny: "Misoginia",
    namecalling: "Insultos",
    profanity: "Palabrotas",
    racism: "Racismo",
    sexual: "Contenido sexual",
    sexwordsorphrases: "Contenido sexual",
    swearing: "Palabrotas"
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
                <p className="moderation-empty">Aquí aparecerán los mensajes que AutoMod retenga.</p>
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
                                {message.level > 0 && ` · nivel ${message.level}`}
                            </span>
                        )}

                        <time>
                            {new Date(message.heldAt).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}
                        </time>
                    </header>

                    <p>{message.message}</p>

                    <div className="multi-chat-panel__automod-actions">
                        <button
                            type="button"
                            disabled={resolvingAutoModId !== null}
                            onClick={() => void resolveAutoModMessage(message, "ALLOW")}
                        >
                            <Check size={14} /> Aprobar
                        </button>

                        <button
                            type="button"
                            disabled={resolvingAutoModId !== null}
                            onClick={() => void resolveAutoModMessage(message, "DENY")}
                        >
                            <X size={14} /> Denegar
                        </button>
                    </div>
                </article>
            ))}
        </div>
    );
}
