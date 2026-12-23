// src/services/SevenTVEmoteService.ts

import { Platform } from "@wavyn/core/shared/Platform";
import ServicesConfig from "@/config/services";

const CACHE_TTL = 5 * 60 * 1000;

export interface SevenTVEmote {
    id: string;
    name: string;
    imageUrl: string;
}

interface SevenTVEmoteData {
    name?: string;
    host?: {
        url?: string;
        files?: {
            name?: string;
            format?: string;
        }[];
    };
}

interface SevenTVEmoteEntry {
    id?: string;
    name?: string;
    data?: SevenTVEmoteData;
}

interface SevenTVEmoteSet {
    id?: string;
    emotes?: SevenTVEmoteEntry[];
}

interface SevenTVUser {
    emote_set?: SevenTVEmoteSet;
}

interface CacheEntry {
    emotes: Map<string, SevenTVEmote>;
    expiresAt: number;
}

class SevenTVEmoteService {
    private readonly cache = new Map<string, CacheEntry>();

    private globalCache: CacheEntry | null = null;

    async load(platform: Platform, userId: string): Promise<Map<string, SevenTVEmote>> {
        if (!userId) {
            return new Map();
        }

        const cacheKey = `${platform}:${userId}`;

        const cached = this.cache.get(cacheKey);

        if (cached && cached.expiresAt > Date.now()) {
            return cached.emotes;
        }

        const sevenTVPlatform = this.getSevenTVPlatform(platform);

        if (!sevenTVPlatform) {
            return new Map();
        }

        try {
            /*
             * Cargamos globales y canal en paralelo.
             *
             * Los globales están cacheados independientemente
             * porque son iguales para todos los canales.
             */
            const [globalEmotes, channelEmotes] = await Promise.all([
                this.loadGlobalEmotes(),
                this.loadChannelEmotes(sevenTVPlatform, userId)
            ]);

            /*
             * Primero añadimos los globales.
             *
             * Después los del canal para que, si existe un
             * emote con el mismo nombre, el del canal tenga
             * prioridad.
             */
            const emotes = new Map<string, SevenTVEmote>();

            for (const [name, emote] of globalEmotes) {
                emotes.set(name, emote);
            }

            for (const [name, emote] of channelEmotes) {
                emotes.set(name, emote);
            }

            this.cache.set(cacheKey, {
                emotes,
                expiresAt: Date.now() + CACHE_TTL
            });

            return emotes;
        } catch (error) {
            console.error(`[7TV] Error cargando emotes de ${platform}:${userId}`, error);

            if (cached) {
                return cached.emotes;
            }

            return new Map();
        }
    }

    clear(): void {
        this.cache.clear();
        this.globalCache = null;
    }

    private async loadGlobalEmotes(): Promise<Map<string, SevenTVEmote>> {
        if (this.globalCache && this.globalCache.expiresAt > Date.now()) {
            return this.globalCache.emotes;
        }

        try {
            const response = await fetch(`${ServicesConfig.sevenTV}/emote-sets/global`);

            if (!response.ok) {
                throw new Error(`7TV global API: ${response.status} ${response.statusText}`);
            }

            const data = (await response.json()) as SevenTVEmoteSet;

            const emotes = this.buildEmoteMap(data);

            this.globalCache = {
                emotes,
                expiresAt: Date.now() + CACHE_TTL
            };

            console.log("[7TV] Emotes globales cargados:", emotes.size);

            return emotes;
        } catch (error) {
            console.error("[7TV] Error cargando emotes globales", error);

            /*
             * Si tenemos una caché anterior aunque haya expirado,
             * la utilizamos como fallback.
             */
            if (this.globalCache) {
                return this.globalCache.emotes;
            }

            return new Map();
        }
    }

    private async loadChannelEmotes(platform: "twitch" | "kick", userId: string): Promise<Map<string, SevenTVEmote>> {
        try {
            const response = await fetch(`${ServicesConfig.sevenTV}/users/${platform}/${encodeURIComponent(userId)}`);

            if (!response.ok) {
                /*
                 * Es perfectamente válido que un canal no tenga
                 * cuenta/configuración en 7TV.
                 */
                if (response.status === 404) {
                    console.log(`[7TV] El usuario ${platform}:${userId} no tiene emotes de canal`);

                    return new Map();
                }

                throw new Error(`7TV channel API: ${response.status} ${response.statusText}`);
            }

            const data = (await response.json()) as SevenTVUser;

            return this.buildEmoteMap(data.emote_set);
        } catch (error) {
            console.error(`[7TV] Error cargando emotes de canal ${platform}:${userId}`, error);

            return new Map();
        }
    }

    private buildEmoteMap(emoteSet?: SevenTVEmoteSet): Map<string, SevenTVEmote> {
        const result = new Map<string, SevenTVEmote>();

        for (const emote of emoteSet?.emotes ?? []) {
            const id = emote.id;
            const name = emote.name ?? emote.data?.name;

            if (!id || !name) {
                continue;
            }

            const imageUrl = this.resolveImageUrl(emote.data?.host);

            if (!imageUrl) {
                continue;
            }

            result.set(name.toLowerCase(), {
                id,
                name,
                imageUrl
            });
        }

        return result;
    }

    private resolveImageUrl(host?: SevenTVEmoteData["host"]): string | null {
        if (!host?.url) {
            return null;
        }

        const preferredFiles = ["4x.webp", "3x.webp", "2x.webp", "1x.webp"];

        for (const fileName of preferredFiles) {
            const file = host.files?.find(item => item.name === fileName);

            if (file?.name) {
                return `${this.normalizeHostUrl(host.url)}/${file.name}`;
            }
        }

        const firstFile = host.files?.find(item => Boolean(item.name));

        if (!firstFile?.name) {
            return null;
        }

        return `${this.normalizeHostUrl(host.url)}/${firstFile.name}`;
    }

    private normalizeHostUrl(url: string): string {
        if (url.startsWith("//")) {
            return `https:${url}`;
        }

        return url;
    }

    private getSevenTVPlatform(platform: Platform): "twitch" | "kick" | null {
        switch (platform) {
            case Platform.Twitch:
                return "twitch";

            case Platform.Kick:
                return "kick";

            default:
                return null;
        }
    }
}

export default new SevenTVEmoteService();
