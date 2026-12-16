// src/shared/Profile.ts

import { Platform } from "@/shared/Platform";

/** Cuentas con las que se puede iniciar sesión. Google solo identifica: no da acceso a ningún chat. */
export const PROVIDERS = ["google", "twitch", "kick", "youtube"] as const;

export type Provider = (typeof PROVIDERS)[number];

export const PROVIDER_LABELS: Record<Provider, string> = {
    google: "Google",
    twitch: "Twitch",
    kick: "Kick",
    youtube: "YouTube"
};

export const isProvider = (value: unknown): value is Provider => PROVIDERS.includes(value as Provider);

export const isPlatform = (value: unknown): value is Platform => Object.values(Platform).includes(value as Platform);

export interface LinkedAccount {
    provider: Provider;
    id: string;
    username: string;
    displayName: string;
    avatarUrl?: string;
    /** La plataforma ha revocado el acceso: hay que volver a conectarla. */
    needsReconnect: boolean;
}

/**
 * Canal de una plataforma. En YouTube, `id` es el del canal, el de un directo suelto (si no aparece en la lista del canal)
 * o vacío para la propia cuenta.
 */
export interface Channel {
    id: string;
    login: string;
    name: string;
    avatarUrl?: string;
}

export interface SelectedChannel extends Channel {
    /** Es el canal de la propia cuenta, no otro que modera. */
    own: boolean;
}

export type Channels = Record<Platform, SelectedChannel | null>;

export interface Profile {
    id: string;
    name: string;
    avatarUrl?: string;
    accounts: LinkedAccount[];
    /** El canal que se modera en cada plataforma. */
    channels: Channels;
    /** Canales de Kick y YouTube añadidos a mano: sus API no dicen en cuáles se es moderador. */
    savedChannels: Record<Platform, Channel[]>;
}
