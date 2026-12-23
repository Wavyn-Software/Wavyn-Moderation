// src/components/Moderation/RewardsModule.tsx

import { ExternalLink } from "lucide-react";

import SimpleIconComponent from "@wavyn/core/components/Icons/SimpleIconComponent";
import LogEntries from "@/components/Moderation/LogEntries";
import type useModerationLog from "@/hooks/useModerationLog";
import { PROVIDER_ICONS, providerStyle, signInUrl } from "@/lib/providers";
import { PLATFORM_LABELS, Platform } from "@wavyn/core/shared/Platform";
import { type Channels, MODERATED_PLATFORMS, type ModeratedPlatform } from "@/shared/Profile";
import type { TwitchEvents } from "@/shared/TwitchEvents";

/** La cola de recompensas de cada plataforma en su ventana, donde un moderador las acepta o las rechaza. */
const QUEUES: Record<ModeratedPlatform, (login: string) => string> = {
    [Platform.Twitch]: login => `https://www.twitch.tv/popout/${encodeURIComponent(login)}/reward-queue`,
    [Platform.Kick]: login => `https://dashboard.kick.com/popout/${encodeURIComponent(login)}/reward-request-queue`
};

interface Props {
    channels: Channels;
    log: ReturnType<typeof useModerationLog>;
    /** Cuáles llegan de Twitch; sin él, aún no se sabe. */
    twitchRewards?: TwitchEvents["rewards"];
}

/**
 * Las colas de recompensas de las plataformas y el historial de las reclamadas. Desde otra web solo podría
 * gestionarlas el dueño del canal, y Twitch no deja poner su cola dentro de esta página: se abren en su ventana.
 */
export default function RewardsModule({ channels, log, twitchRewards }: Readonly<Props>) {
    return (
        <>
            <div className="moderation-rewards">
                {MODERATED_PLATFORMS.map(platform => {
                    const channel = channels[platform];
                    if (!channel) return null;

                    return (
                        <button
                            key={platform}
                            type="button"
                            className="panel-button moderation-rewards__queue"
                            style={providerStyle(platform)}
                            title={`Aceptar o rechazar las recompensas en la cola de ${PLATFORM_LABELS[platform]}`}
                            onClick={() =>
                                window.open(
                                    QUEUES[platform](channel.login),
                                    `wavyn-rewards-${platform}`,
                                    "popup,width=460,height=760"
                                )
                            }
                        >
                            <SimpleIconComponent
                                icon={PROVIDER_ICONS[platform]}
                                color="currentColor"
                                size={14}
                            />
                            Cola de {PLATFORM_LABELS[platform]}
                            <ExternalLink size={13} />
                        </button>
                    );
                })}
            </div>

            {twitchRewards === "reconnect" && (
                <p className="moderation-notice">
                    Para ver todas las recompensas reclamadas en tu canal de Twitch, con su nombre,{" "}
                    <a href={signInUrl(Platform.Twitch)}>vuelve a conectar tu cuenta</a>.
                </p>
            )}

            <LogEntries
                log={log}
                empty="Todavía no hay ninguna recompensa reclamada guardada."
            />

            {twitchRewards === "text" && (
                <p className="moderation-hint">
                    De Twitch solo llegan las que llevan un mensaje, sin su nombre: las demás solo las recibe el dueño del canal.
                </p>
            )}
        </>
    );
}
