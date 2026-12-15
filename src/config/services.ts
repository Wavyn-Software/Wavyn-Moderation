// src/config/services.ts

/** Servicios externos que se consultan desde el navegador. */
const ServicesConfig = {
    /** Imágenes de los emojis: `${twemoji}/${codePoints}.png`. */
    twemoji: "https://cdn.jsdelivr.net/gh/jdecked/twemoji@latest/assets/72x72",

    /** API de 7TV (emotes). */
    sevenTV: "https://7tv.io/v3",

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
