// src/lib/providers.ts

import { type SimpleIcon, siGoogle, siKick, siTwitch, siYoutube } from "simple-icons";

import type { Provider } from "@/shared/Profile";

export const PROVIDER_ICONS: Record<Provider, SimpleIcon> = {
    google: siGoogle,
    twitch: siTwitch,
    kick: siKick,
    youtube: siYoutube
};

/** Para qué sirve vincular cada cuenta. */
export const PROVIDER_DESCRIPTIONS: Record<Provider, string> = {
    google: "Solo para iniciar sesión: no da acceso a ningún chat.",
    twitch: "Moderar, escribir y fijar mensajes en Twitch.",
    kick: "Moderar y escribir en Kick.",
    youtube: "Leer el chat de los directos de tu canal, borrar mensajes y responder."
};

/** Inicia sesión con la cuenta o, con la sesión iniciada, la vincula. */
export const signInUrl = (provider: Provider) => `/api/auth/${provider}/start`;

export const providerStyle = (provider: Provider) =>
    ({ "--platform-color": `#${PROVIDER_ICONS[provider].hex}` }) as React.CSSProperties;
