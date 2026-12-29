// src/components/Moderation/StreamPlayer.tsx

import { Platform } from "@wavyn/core/shared/Platform";
import { t } from "@wavyn/core/i18n";
import type { Channel, ModeratedPlatform } from "@/shared/Profile";

function getPlayerUrl(platform: ModeratedPlatform, login: string) {
    if (platform === Platform.Kick) return `https://player.kick.com/${encodeURIComponent(login)}?autoplay=true&muted=true`;

    const query = new URLSearchParams({
        channel: login,
        // Twitch exige el dominio de la página que lo incrusta.
        parent: window.location.hostname,
        autoplay: "true",
        muted: "true"
    });

    return `https://player.twitch.tv/?${query}`;
}

/** El reproductor de la plataforma. Empieza sin sonido: con él, los navegadores no dejan que empiece solo. */
export default function StreamPlayer({ platform, channel }: Readonly<{ platform: ModeratedPlatform; channel: Channel }>) {
    return (
        <iframe
            // Otro reproductor, no el mismo con otra dirección: así no se añade al historial del navegador.
            key={platform}
            className="moderation-player"
            src={getPlayerUrl(platform, channel.login)}
            title={t("moderation.streamPlayer.sStream", { name: channel.name })}
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
        />
    );
}
