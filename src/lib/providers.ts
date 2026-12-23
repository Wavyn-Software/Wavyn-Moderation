// src/lib/providers.ts

import { type SimpleIcon, siKick, siTwitch, siYoutube } from "simple-icons";

import type { Provider } from "@/shared/Profile";

export const PROVIDER_ICONS: Record<Provider, SimpleIcon> = {
    twitch: siTwitch,
    kick: siKick,
    youtube: siYoutube
};

/** Para qué sirve vincular cada cuenta. */
export const PROVIDER_DESCRIPTIONS: Record<Provider, string> = {
    twitch: "Moderar, escribir y fijar mensajes en los canales de Twitch que moderas.",
    kick: "Moderar y escribir en los canales de Kick que moderas.",
    youtube: "Leer el chat de los directos de tu canal, borrar mensajes y responder."
};

/** Conecta la cuenta en la aplicación (OAuth del backend) y la vincula al perfil de las demás. */
export const signInUrl = (provider: Provider) => `/api/auth/${provider}/start`;

export const providerStyle = (provider: Provider) =>
    ({ "--platform-color": `#${PROVIDER_ICONS[provider].hex}` }) as React.CSSProperties;
