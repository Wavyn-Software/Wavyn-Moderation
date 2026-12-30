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

/** El hueco del reproductor en la página de moderación, que se coloca encima (lib/streamPlayer.ts). */
export default function StreamPlayer({ platform, channel, path, live }: Readonly<Props>) {
    const slotRef = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        if (slotRef.current) dockStream(slotRef.current, { platform, channel, path });
    }, [platform, channel, path]);

    const leave = useStableCallback(() => {
        // En la misma página: se cambia de plataforma
        if (live && window.location.pathname !== path) floatStream();
        else closeStream();
    });

    // Antes de dibujar la página nueva, para que pase directamente a la ventana flotante.
    useLayoutEffect(() => leave, [leave]);

    return (
        <div
            ref={slotRef}
            className="moderation-player-slot"
        />
    );
}
