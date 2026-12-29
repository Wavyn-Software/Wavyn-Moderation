// src/components/Moderation/StreamPlayer.tsx

import { useLayoutEffect, useRef } from "react";

import useStableCallback from "@wavyn/core/hooks/useStableCallback";
import { closeStream, dockStream, floatStream } from "@/lib/streamPlayer";
import type { Channel, ModeratedPlatform } from "@/shared/Profile";

interface Props {
    platform: ModeratedPlatform;
    channel: Channel;
    /** La página en la que está: al salir de ella, el directo sigue en la ventana flotante. */
    path: string;
    /** Sin directo no hay nada que seguir viendo. */
    live: boolean;
}

/** El sitio del reproductor en la página de moderación (lib/streamPlayer.ts). */
export default function StreamPlayer({ platform, channel, path, live }: Readonly<Props>) {
    const slotRef = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        if (slotRef.current) dockStream(slotRef.current, { platform, channel, path });
    }, [platform, channel, path]);

    const leave = useStableCallback(() => {
        // En la misma página: lo ha cerrado el usuario
        if (live && window.location.pathname !== path) floatStream();
        else closeStream();
    });

    // Antes de que React quite el hueco: fuera del documento, el reproductor se volvería a cargar.
    useLayoutEffect(() => leave, [leave]);

    return (
        <div
            ref={slotRef}
            className="moderation-player-slot"
        />
    );
}
