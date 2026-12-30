// src/lib/twitchPlayer.ts

/** El reproductor de Twitch con su SDK (https://dev.twitch.tv/docs/embed/video-and-clips): el mismo, pero se puede reanudar. */
interface TwitchPlayer {
    addEventListener(event: string, callback: () => void): void;
    isPaused(): boolean;
    play(): void;
}

interface TwitchSdk {
    Player: (new (element: HTMLElement, options: Record<string, unknown>) => TwitchPlayer) & Record<"PAUSE", string>;
}

declare global {
    interface Window {
        Twitch?: TwitchSdk;
    }
}

const SDK_URL = "https://player.twitch.tv/js/embed/v1.js";
/** Lo que se espera a que nada lo tape, y cuántas veces se prueba. */
const RETRY_MS = 700;
const RETRIES = 20;

let loading: Promise<TwitchSdk> | null = null;

function loadSdk() {
    loading ??= new Promise<TwitchSdk>((resolve, reject) => {
        const script = document.createElement("script");

        script.src = SDK_URL;
        script.onload = () => (window.Twitch ? resolve(window.Twitch) : reject(new Error("Twitch SDK")));
        script.onerror = () => reject(new Error("Twitch SDK"));
        document.head.append(script);
    }).catch((error: unknown) => {
        // Sin conexión: se vuelve a pedir la próxima vez
        loading = null;
        throw error;
    });

    return loading;
}

/**
 * Twitch para su reproductor si algo lo tapa, aunque sea un momento (un menú, un aviso, la propia ventana al cambiar de
 * sitio). Cuando ya no lo tapa nada, se reanuda; si lo ha parado el usuario, que ha pulsado dentro, no.
 */
function resumeWhenVisible(player: TwitchPlayer, host: HTMLElement) {
    let timer = 0;

    player.addEventListener(window.Twitch?.Player.PAUSE ?? "pause", () => {
        const frame = host.querySelector("iframe");
        if (!frame || document.activeElement === frame) return;

        let tries = 0;

        clearInterval(timer);
        timer = window.setInterval(() => {
            const stop = !host.isConnected || document.activeElement === frame || ++tries > RETRIES;

            if (stop || !player.isPaused()) clearInterval(timer);
            else player.play();
        }, RETRY_MS);
    });
}

/** Pone el reproductor en `host`. Falla si no se puede cargar el SDK. */
export async function createTwitchPlayer(host: HTMLElement, channel: string) {
    const { Player } = await loadSdk();

    // Se ha cerrado mientras se cargaba
    if (!host.isConnected) return;

    const player = new Player(host, {
        channel,
        // Twitch exige el dominio de la página que lo incrusta.
        parent: [window.location.hostname],
        width: "100%",
        height: "100%",
        autoplay: true,
        muted: false
    });

    // Su título saldría como tooltip encima del vídeo, y Twitch lo pararía; el nombre ya lo tiene `host`
    host.querySelector("iframe")?.removeAttribute("title");
    resumeWhenVisible(player, host);
}
