// shared/platform/Platform.ts

export enum Platform {
    Twitch = "twitch",
    Kick = "kick",
    YouTube = "youtube"
}

/** Nombre visible de cada plataforma. */
export const PLATFORM_LABELS: Record<Platform, string> = {
    [Platform.Twitch]: "Twitch",
    [Platform.Kick]: "Kick",
    [Platform.YouTube]: "YouTube"
};
