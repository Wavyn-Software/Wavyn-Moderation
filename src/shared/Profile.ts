// src/shared/Profile.ts

import { Platform } from "@wavyn/core/shared/Platform";

/** Cuentas que se pueden conectar en la aplicación. */
export const PROVIDERS = ["twitch", "kick", "youtube"] as const;

export type Provider = (typeof PROVIDERS)[number];

export const PROVIDER_LABELS: Record<Provider, string> = {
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

/** Canal de una plataforma. En YouTube, `id` va vacío: siempre es el de la propia cuenta. */
export interface Channel {
    id: string;
    login: string;
    name: string;
    avatarUrl?: string;
}

/** Canal encontrado con el buscador. */
export interface ChannelResult extends Channel {
    /** Faltan si Kick solo ha dado el canal de ese nombre exacto. */
    followers?: number;
    live?: boolean;
}

/** Letras que hay que escribir para buscar canales. */
export const MIN_CHANNEL_SEARCH = 2;

export interface SelectedChannel extends Channel {
    /** Es el canal de la propia cuenta, no otro que modera. */
    own: boolean;
}

/** Plataformas en las que se puede moderar otro canal. YouTube no permite saber si se es moderador. */
export const MODERATED_PLATFORMS = [Platform.Twitch, Platform.Kick] as const;

export type ModeratedPlatform = (typeof MODERATED_PLATFORMS)[number];

export const isModeratedPlatform = (value: unknown): value is ModeratedPlatform =>
    MODERATED_PLATFORMS.includes(value as ModeratedPlatform);

export type Channels = Record<Platform, SelectedChannel | null>;

/** Los canales de una misma persona en varias plataformas, uno de cada una (p. ej. si emite en todas a la vez). */
export interface ChannelGroup {
    id: string;
    name: string;
    channels: Partial<Record<ModeratedPlatform, Channel>>;
    /** «Mis canales»: los de las cuentas vinculadas. Se crea solo y no se edita ni se borra. */
    own?: boolean;
}

/** El id del grupo «Mis canales» (no se guarda: sale de las cuentas vinculadas). */
export const OWN_GROUP_ID = "my-channels";

export const MAX_GROUP_NAME = 40;

export interface Profile {
    id: string;
    name: string;
    avatarUrl?: string;
    /** La cuenta que da el nombre y la imagen del perfil. */
    display: Provider | null;
    accounts: LinkedAccount[];
    /** El canal que se modera en cada plataforma. */
    channels: Channels;
    /** Canales de Kick añadidos a mano: su API no da la lista de los que se moderan. */
    savedChannels: Channel[];
    groups: ChannelGroup[];
}
