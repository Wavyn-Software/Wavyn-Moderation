// src/components/Moderation/RewardsModule.tsx

import { ExternalLink } from "lucide-react";

import SimpleIconComponent from "@/components/Icons/SimpleIconComponent";
import ActivityList from "@/components/Moderation/ActivityList";
import { PROVIDER_ICONS, providerStyle } from "@/lib/providers";
import type { Activity } from "@/shared/Activity";
import { PLATFORM_LABELS, Platform } from "@/shared/Platform";
import { type Channels, MODERATED_PLATFORMS, type ModeratedPlatform } from "@/shared/Profile";

/** La cola de recompensas de cada plataforma en su ventana, donde un moderador las acepta o las rechaza. */
const QUEUES: Record<ModeratedPlatform, (login: string) => string> = {
    [Platform.Twitch]: login => `https://www.twitch.tv/popout/${encodeURIComponent(login)}/reward-queue`,
    [Platform.Kick]: login => `https://dashboard.kick.com/popout/${encodeURIComponent(login)}/reward-request-queue`
};

/**
 * Las colas de recompensas de las plataformas y las reclamadas que llegan por el chat. Desde otra web solo podría
 * gestionarlas el dueño del canal, y Twitch no deja poner su cola dentro de esta página: se abren en su ventana.
 */
export default function RewardsModule({ channels, redemptions }: Readonly<{ channels: Channels; redemptions: Activity[] }>) {
    return (
        <>
            <div className="moderation-rewards">
                <p>Las recompensas reclamadas se aceptan o se rechazan en la cola de cada plataforma.</p>

                {MODERATED_PLATFORMS.map(platform => {
                    const channel = channels[platform];
                    if (!channel) return null;

                    return (
                        <button
                            key={platform}
                            type="button"
                            className="panel-button moderation-rewards__queue"
                            style={providerStyle(platform)}
                            title={`Abre la cola de recompensas de ${PLATFORM_LABELS[platform]}`}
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

            {redemptions.length > 0 && <ActivityList items={redemptions} />}

            {channels.twitch && redemptions.length === 0 && (
                <p className="moderation-empty">Aquí aparecerán las recompensas reclamadas en Twitch que lleven un mensaje.</p>
            )}
        </>
    );
}
