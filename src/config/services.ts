// src/config/services.ts

import CoreServicesConfig from "@wavyn/core/config/services";

/** Servicios externos que se consultan desde el navegador: los del core (emojis y 7TV) y los de la app. */
const ServicesConfig = {
    ...CoreServicesConfig,

    twitch: {
        chat: "wss://irc-ws.chat.twitch.tv:443",
        eventSub: "wss://eventsub.wss.twitch.tv/ws",
        /** Imágenes de los emotes: `${emotes}/${id}/default/dark/3.0`. */
        emotes: "https://static-cdn.jtvnw.net/emoticons/v2"
    },

    kick: {
        /** API web de Kick: insignias de suscriptor del canal. */
        webApi: "https://kick.com/api/v2",
        /** Imágenes de los emotes: `${emotes}/${id}/fullsize`. */
        emotes: "https://files.kick.com/emotes",
        /** Insignias que no están en /public/badges/kick. */
        badges: "https://cpwemotes.co.uk/kick/kickBadges"
    },

    /** Pub/sub de Redis (solo lectura), donde el backend publica el chat de Kick. */
    redisSubscribe: (channel: string) => `wss://redis.xtomanuel.dev/?mode=sub&channel=${encodeURIComponent(channel)}`
};

export default ServicesConfig;
