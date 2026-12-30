// src/lib/streamPlayer.ts

import { useSyncExternalStore } from "react";

import { t } from "@wavyn/core/i18n";
import { Platform } from "@wavyn/core/shared/Platform";
import { createTwitchPlayer } from "@/lib/twitchPlayer";
import type { Channel, ModeratedPlatform } from "@/shared/Profile";

/**
 * El directo que se está viendo. Hay uno solo en toda la aplicación, y su reproductor pasa de la página de moderación a la
 * ventana flotante (StreamWindow.tsx) y al revés sin volver a cargarse: por eso no lo dibuja React.
 */
export interface PlayingStream {
    platform: ModeratedPlatform;
    channel: Channel;
    /** La página de moderación en la que se abrió. */
    path: string;
}

interface State {
    stream: PlayingStream | null;
    /** Fuera de su página, en la ventana flotante. */
    floating: boolean;
}

const NOTHING: State = { stream: null, floating: false };

let state = NOTHING;
let player: HTMLElement | null = null;
let floatingHost: HTMLElement | null = null;
const listeners = new Set<() => void>();

function setState(next: State) {
    state = next;
    for (const listener of listeners) listener();
}

function createIframe({ platform, channel }: PlayingStream) {
    const element = document.createElement("iframe");
    const login = encodeURIComponent(channel.login);

    element.allow = "autoplay; fullscreen; encrypted-media; picture-in-picture";
    element.allowFullscreen = true;
    element.src =
        platform === Platform.Kick
            ? `https://player.kick.com/${login}?autoplay=true&muted=false`
            : `https://player.twitch.tv/?channel=${login}&parent=${window.location.hostname}&autoplay=true&muted=false`;

    return element;
}

/** El reproductor de la plataforma. Empieza solo, con el volumen de la última vez (desktop/src/player.js). */
function createPlayer(stream: PlayingStream) {
    const element = document.createElement("div");

    element.className = "moderation-player";
    element.role = "group";
    element.ariaLabel = t("moderation.streamPlayer.sStream", { name: stream.channel.name });

    return element;
}

function startPlayer(element: HTMLElement, stream: PlayingStream) {
    if (stream.platform !== Platform.Twitch) {
        element.append(createIframe(stream));
        return;
    }

    createTwitchPlayer(element, stream.channel.login).catch(() => {
        if (element.isConnected) element.replaceChildren(createIframe(stream));
    });
}

/** Lo cambia de sitio sin que se vuelva a cargar, si el navegador sabe hacerlo. */
function movePlayer(element: HTMLElement, parent: HTMLElement) {
    if (element.parentElement === parent) return;

    if (element.isConnected && "moveBefore" in parent) parent.moveBefore(element, null);
    else parent.append(element);
}

/** Lo pone en su página. Si es el que ya se estaba viendo, sigue por donde iba; si no, sustituye al otro. */
export function dockStream(slot: HTMLElement, stream: PlayingStream) {
    const same = state.stream?.platform === stream.platform && state.stream.channel.login === stream.channel.login;

    if (same && player) {
        movePlayer(player, slot);
    } else {
        player?.remove();
        player = createPlayer(stream);
        slot.append(player);
        startPlayer(player, stream);
    }

    setState({ stream, floating: false });
}

/** Al salir de su página, sigue en la ventana flotante. */
export function floatStream() {
    if (!player || !state.stream) return;
    if (!floatingHost) return closeStream();

    movePlayer(player, floatingHost);
    setState({ stream: state.stream, floating: true });
}

export function closeStream() {
    player?.remove();
    player = null;
    setState(NOTHING);
}

/** El hueco de la ventana flotante; sin ella no hay dónde seguir viéndolo. */
export function setFloatingHost(element: HTMLElement | null) {
    floatingHost = element;
    if (!element && state.floating) closeStream();
}

function subscribe(listener: () => void) {
    listeners.add(listener);

    return () => void listeners.delete(listener);
}

export const getPlayingStream = () => state.stream;

export function usePlayingStream() {
    return useSyncExternalStore(
        subscribe,
        () => state,
        () => NOTHING
    );
}
