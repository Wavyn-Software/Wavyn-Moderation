// src/components/Moderation/ChatModesModule.tsx

import { useEffect, useState } from "react";

import ChatModesSection, { type ChatModesChange } from "@wavyn/core/components/Moderation/ChatModesSection";
import { ApiError, apiRequest } from "@wavyn/core/lib/api";
import type { ChatModes } from "@wavyn/core/shared/ChatModes";
import { Platform } from "@wavyn/core/shared/Platform";

import { t } from "@wavyn/core/i18n";
import { signInUrl } from "@/lib/providers";
import type { Channel } from "@/shared/Profile";

interface Props {
    channelId: string;
    /** Null si no se está leyendo el chat. */
    modes: ChatModes | null;
    onChange: (modes: Partial<ChatModes>) => void;
    /** El último aviso del modo escudo. */
    shield: boolean | null;
    /** El canal de Kick, si se emite también ahí. */
    kick: Channel | null;
}

/**
 * Los modos del chat (de Wavyn-Core) en el módulo de la página de moderación: llegan con el chat, y el modo escudo se
 * consulta al abrirlo. Con Kick, una columna para cada plataforma.
 */
export default function ChatModesModule({ channelId, modes, onChange, shield: announced, kick }: Readonly<Props>) {
    const [shield, setShield] = useState<boolean | null>(null);
    /** Por qué no se pueden cambiar. */
    const [problem, setProblem] = useState<{ message: string; reconnect: boolean } | null>(null);

    useEffect(() => {
        let active = true;

        apiRequest<{ shield: boolean }>(`/api/twitch/chat-modes?channelId=${channelId}`).then(
            result => {
                if (active) setShield(current => current ?? result.shield);
            },
            (error: unknown) => {
                if (!active) return;

                setProblem({
                    message: error instanceof Error ? error.message : t("moderation.chatModesModule.couldntCheckShieldMode"),
                    reconnect: error instanceof ApiError && error.status === 409
                });
            }
        );

        return () => {
            active = false;
        };
    }, [channelId]);

    useEffect(() => {
        if (announced !== null) setShield(announced);
    }, [announced]);

    async function update(change: ChatModesChange) {
        await apiRequest("/api/twitch/chat-modes", { method: "PUT", body: { channelId, ...change } });

        if ("shield" in change) setShield(change.shield);
        else onChange(change);
    }

    return (
        <div className="moderation-scroll">
            <ChatModesSection
                layout="columns"
                modes={modes}
                shield={shield}
                update={update}
                disabled={problem?.reconnect === true}
                notice={problem?.reconnect ? t("moderation.chatModesModule.theTwitchAccountIsMissingThe") : problem?.message}
                reconnect={
                    problem?.reconnect && (
                        <a
                            className="panel-button"
                            href={signInUrl(Platform.Twitch)}
                        >
                            {t("moderation.chatModesModule.reconnectYourAccount")}
                        </a>
                    )
                }
                kickLink={kick ? `https://kick.com/popout/${encodeURIComponent(kick.login)}/chat` : null}
                openLink={url => window.open(url, "wavyn-kick-chat", "popup,width=460,height=760")}
            />
        </div>
    );
}
