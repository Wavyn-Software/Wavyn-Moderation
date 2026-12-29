// src/lib/streamPlayer.ts

import { useSyncExternalStore } from "react";

import { t } from "@wavyn/core/i18n";
import { Platform } from "@wavyn/core/shared/Platform";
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
let frame: HTMLIFrameElement | null = null;
let floatingHost: HTMLElement | null = null;
const listeners = new Set<() => void>();

function setState(next: State) {
    state = next;
    for (const listener of listeners) listener();
}

function getPlayerUrl({ platform, channel }: PlayingStream) {
    if (platform === Platform.Kick) {
        return `https://player.kick.com/${encodeURIComponent(channel.login)}?autoplay=true&muted=false`;
    }

    const query = new URLSearchParams({
        channel: channel.login,
        // Twitch exige el dominio de la página que lo incrusta.
        parent: window.location.hostname,
        autoplay: "true",
        muted: "false"
    });

    return `https://player.twitch.tv/?${query}`;
}

/** El reproductor de la plataforma. Empieza solo, con el volumen de la última vez (desktop/src/player.js). */
function createFrame(stream: PlayingStream) {
    const element = document.createElement("iframe");

    element.className = "moderation-player";
    element.title = t("moderation.streamPlayer.sStream", { name: stream.channel.name });
    element.allow = "autoplay; fullscreen; encrypted-media; picture-in-picture";
    element.allowFullscreen = true;
    element.src = getPlayerUrl(stream);

    return element;
}

/** Lo cambia de sitio sin que se vuelva a cargar, si el navegador sabe hacerlo. */
function moveFrame(element: HTMLIFrameElement, parent: HTMLElement) {
    if (element.parentElement === parent) return;

    if (element.isConnected && "moveBefore" in parent) parent.moveBefore(element, null);
    else parent.append(element);
}

/** Lo pone en su página. Si es el que ya se estaba viendo, sigue por donde iba; si no, sustituye al otro. */
export function dockStream(slot: HTMLElement, stream: PlayingStream) {
    const same = state.stream?.platform === stream.platform && state.stream.channel.login === stream.channel.login;

    if (!same || !frame) {
        frame?.remove();
        frame = createFrame(stream);
    }

    moveFrame(frame, slot);
    setState({ stream, floating: false });
}

/** Al salir de su página, sigue en la ventana flotante. */
export function floatStream() {
    if (!frame || !state.stream) return;
    if (!floatingHost) return closeStream();

    moveFrame(frame, floatingHost);
    setState({ stream: state.stream, floating: true });
}

export function closeStream() {
    frame?.remove();
    frame = null;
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
