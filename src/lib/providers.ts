// src/lib/providers.ts

import { type SimpleIcon, siKick, siTwitch, siYoutube } from "simple-icons";

import { t } from "@wavyn/core/i18n";
import type { Provider } from "@/shared/Profile";

export const PROVIDER_ICONS: Record<Provider, SimpleIcon> = {
    twitch: siTwitch,
    kick: siKick,
    youtube: siYoutube
};

/** Para qué sirve vincular cada cuenta. */
export const PROVIDER_DESCRIPTIONS: Record<Provider, string> = {
    get twitch() {
        return t("moderation.providers.moderateWriteAndPinMessagesOn");
    },
    get kick() {
        return t("moderation.providers.moderateAndWriteOnTheKick");
    },
    get youtube() {
        return t("moderation.providers.readTheLiveChatOfYour");
    }
};

/** Conecta la cuenta en la aplicación (OAuth del backend) y la vincula al perfil de las demás. */
export const signInUrl = (provider: Provider) => `/api/auth/${provider}/start`;

export const providerStyle = (provider: Provider) =>
    ({ "--platform-color": `#${PROVIDER_ICONS[provider].hex}` }) as React.CSSProperties;
