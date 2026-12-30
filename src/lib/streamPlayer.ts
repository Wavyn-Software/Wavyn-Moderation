// src/lib/streamPlayer.ts

import { useSyncExternalStore } from "react";

import { t } from "@wavyn/core/i18n";
import { Platform } from "@wavyn/core/shared/Platform";
import { createTwitchPlayer } from "@/lib/twitchPlayer";
import type { Channel, ModeratedPlatform } from "@/shared/Profile";

/**
 * El directo que se está viendo. Hay uno solo en toda la aplicación, y su reproductor pasa de la página de moderación a la
 * ventana flotante (StreamWindow.tsx) y al revés sin pararse: por eso no lo dibuja React. Está siempre en el mismo sitio
 * del documento, encima de todo, y solo se coloca sobre el hueco que toque: Twitch se para si se cambia de elemento, aunque
 * sea con moveBefore, que no lo vuelve a cargar.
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
/** El hueco sobre el que está: el de la página o el de la ventana flotante. */
let slot: HTMLElement | null = null;
let floatingHost: HTMLElement | null = null;
let frame = 0;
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

/** Lo pone encima de su hueco. */
function placePlayer() {
    if (!player || !slot) return;

    const { left, top, width, height } = slot.getBoundingClientRect();
    // El hueco todavía no se ve: se queda donde estaba, porque sin tamaño Twitch se pararía
    if (!width || !height) return;

    // El hueco se escala al arrastrar su módulo o cambiarlo de tamaño: el vídeo también, sin recolocarse por dentro
    const scale = width / slot.offsetWidth;
    const scaled = Math.abs(width - slot.offsetWidth) >= 1;

    const style = {
        left: `${left}px`,
        top: `${top}px`,
        width: `${scaled ? slot.offsetWidth : width}px`,
        height: `${scaled ? slot.offsetHeight : height}px`,
        transform: scaled ? `scale(${scale})` : "",
        // Detrás de una pestaña no se ve
        visibility: getComputedStyle(slot).visibility,
        zIndex: slot.closest(".stream-window") ? "901" : slot.closest(".moderation-module--dragging") ? "2" : "0"
    };

    for (const [name, value] of Object.entries(style) as [keyof typeof style, string][]) {
        if (player.style[name] !== value) player.style[name] = value;
    }
}

/** El hueco se mueve con la página, con la ventana flotante y con los módulos: se mira en cada fotograma. */
function followSlot() {
    placePlayer();
    frame = requestAnimationFrame(followSlot);
}

function moveTo(next: HTMLElement) {
    slot = next;
    cancelAnimationFrame(frame);
    followSlot();
}

function removePlayer() {
    cancelAnimationFrame(frame);
    player?.remove();
    player = null;
    slot = null;
}

/** Lo pone en su página. Si es el que ya se estaba viendo, sigue por donde iba; si no, sustituye al otro. */
export function dockStream(pageSlot: HTMLElement, stream: PlayingStream) {
    const same = state.stream?.platform === stream.platform && state.stream.channel.login === stream.channel.login;

    if (same && player) {
        moveTo(pageSlot);
    } else {
        removePlayer();
        player = createPlayer(stream);
        document.body.append(player);
        moveTo(pageSlot);
        startPlayer(player, stream);
    }

    setState({ stream, floating: false });
}

/** Al salir de su página, sigue en la ventana flotante. */
export function floatStream() {
    if (!player || !state.stream) return;
    if (!floatingHost) return closeStream();

    moveTo(floatingHost);
    setState({ stream: state.stream, floating: true });
}

export function closeStream() {
    removePlayer();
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
