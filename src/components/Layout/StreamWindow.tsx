// src/components/Layout/StreamWindow.tsx

import { GripVertical, Maximize2, X } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";

import SimpleIconComponent from "@wavyn/core/components/Icons/SimpleIconComponent";
import useSavedState from "@wavyn/core/hooks/useSavedState";
import { t } from "@wavyn/core/i18n";
import { PROVIDER_ICONS, providerStyle } from "@/lib/providers";
import { closeStream, setFloatingHost, usePlayingStream } from "@/lib/streamPlayer";

/** Dónde está: la distancia a la derecha y abajo, para que siga en su esquina al cambiar el tamaño de la aplicación. */
interface Box {
    right: number;
    bottom: number;
    width: number;
}

interface Drag {
    x: number;
    y: number;
    from: Box;
}

const DEFAULT_BOX: Box = { right: 20, bottom: 20, width: 400 };
const MIN_WIDTH = 260;
const MARGIN = 8;
const STEP = 20;
/** La cabecera y los bordes (_StreamWindow.scss). */
const CHROME_HEIGHT = 38;

const CORNERS = ["top-left", "top-right", "bottom-left", "bottom-right"] as const;
type Corner = (typeof CORNERS)[number];

const isBox = (value: unknown): value is Box => {
    const box = value as Partial<Box> | null;

    return [box?.right, box?.bottom, box?.width].every(Number.isFinite);
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, Math.max(min, max)));
const getHeight = (width: number) => (width * 9) / 16 + CHROME_HEIGHT;

/** Entera dentro de la aplicación, sea cual sea su tamaño. */
function fit({ right, bottom, width }: Box): Box {
    const { innerWidth, innerHeight } = window;
    const maxWidth = Math.min(innerWidth - 2 * MARGIN, ((innerHeight - 2 * MARGIN - CHROME_HEIGHT) * 16) / 9);
    const fitted = Math.min(Math.max(width, MIN_WIDTH), maxWidth);

    return {
        width: fitted,
        right: clamp(right, MARGIN, innerWidth - fitted - MARGIN),
        bottom: clamp(bottom, MARGIN, innerHeight - getHeight(fitted) - MARGIN)
    };
}

/** El tamaño al tirar de una esquina: la contraria no se mueve. */
function resize(from: Box, corner: Corner, dx: number): Box {
    const { innerWidth, innerHeight } = window;
    const toRight = corner.endsWith("right");
    const toBottom = corner.startsWith("bottom");
    const left = innerWidth - from.right - from.width;
    const top = innerHeight - from.bottom - getHeight(from.width);

    const maxWidth = Math.min(
        innerWidth - MARGIN - (toRight ? left : from.right),
        ((innerHeight - MARGIN - CHROME_HEIGHT - (toBottom ? top : from.bottom)) * 16) / 9
    );
    const width = clamp(from.width + (toRight ? dx : -dx), MIN_WIDTH, maxWidth);

    return {
        width,
        right: toRight ? from.right + from.width - width : from.right,
        bottom: toBottom ? from.bottom + getHeight(from.width) - getHeight(width) : from.bottom
    };
}

/**
 * El directo que se estaba viendo, sobre las demás páginas, hasta que se cierra o se abre otro. Se mueve por su cabecera y
 * cambia de tamaño por las esquinas; se recuerda dónde estaba.
 */
export default function StreamWindow() {
    const navigate = useNavigate();
    const { stream, floating } = usePlayingStream();

    const [saved, setSaved] = useSavedState<Box>("wavyn.streamWindow", DEFAULT_BOX, isBox);
    /** Mientras se arrastra: se guarda al soltar. */
    const [moving, setMoving] = useState<Box | null>(null);
    const dragRef = useRef<Drag | null>(null);

    // Al cambiar el tamaño de la aplicación, se vuelve a colocar dentro.
    const [, redraw] = useState(0);

    useEffect(() => {
        if (!floating) return;

        const onResize = () => redraw(count => count + 1);

        window.addEventListener("resize", onResize);

        return () => window.removeEventListener("resize", onResize);
    }, [floating]);

    const box = floating ? (moving ?? fit(saved)) : DEFAULT_BOX;

    /** Lo que se arrastra: la ventana entera o una de sus esquinas. */
    const dragProps = (change: (from: Box, dx: number, dy: number) => Box) => ({
        onPointerDown: (event: PointerEvent<HTMLElement>) => {
            if (event.button !== 0) return;

            event.currentTarget.setPointerCapture(event.pointerId);
            dragRef.current = { x: event.clientX, y: event.clientY, from: box };
        },
        onPointerMove: ({ clientX, clientY }: PointerEvent) => {
            const drag = dragRef.current;

            if (drag) setMoving(change(drag.from, clientX - drag.x, clientY - drag.y));
        },
        onPointerUp: ({ clientX, clientY }: PointerEvent) => {
            const drag = dragRef.current;

            // Con el último punto, que puede no haberse dibujado todavía
            if (drag && moving) setSaved(change(drag.from, clientX - drag.x, clientY - drag.y));
            dragRef.current = null;
            setMoving(null);
        },
        onPointerCancel: () => {
            dragRef.current = null;
            setMoving(null);
        }
    });

    const move = (from: Box, dx: number, dy: number) => fit({ ...from, right: from.right - dx, bottom: from.bottom - dy });

    function onKeyDown(event: KeyboardEvent) {
        const step = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[event.key];
        if (!step) return;

        event.preventDefault();
        setSaved(move(box, step[0], step[1]));
    }

    const name = stream?.channel.name ?? "";

    return (
        <section
            className="stream-window"
            // Siempre en la página, aunque no se vea: el reproductor se coloca aquí al salir de la suya.
            hidden={!floating}
            aria-label={t("moderation.streamWindow.region", { name })}
            style={{ right: box.right, bottom: box.bottom, width: box.width, ...(stream && providerStyle(stream.platform)) }}
        >
            <header className="stream-window__header">
                <button
                    type="button"
                    className="stream-window__handle"
                    // Sin `title`: el texto de ayuda taparía el vídeo y Twitch lo pararía
                    aria-label={t("moderation.streamWindow.move", { name })}
                    onKeyDown={onKeyDown}
                    {...dragProps(move)}
                >
                    <GripVertical size={14} />
                    {stream && (
                        <SimpleIconComponent
                            icon={PROVIDER_ICONS[stream.platform]}
                            color="currentColor"
                            size={13}
                        />
                    )}
                    <span>{name}</span>
                </button>

                <button
                    type="button"
                    className="stream-window__button"
                    aria-label={t("moderation.streamWindow.open")}
                    onClick={() => stream && void navigate(stream.path)}
                >
                    <Maximize2 size={14} />
                </button>

                <button
                    type="button"
                    className="stream-window__button"
                    aria-label={t("moderation.streamWindow.close")}
                    onClick={closeStream}
                >
                    <X size={15} />
                </button>
            </header>

            <div
                ref={setFloatingHost}
                className="stream-window__video"
            />

            {CORNERS.map(corner => (
                <span
                    key={corner}
                    className={`stream-window__corner stream-window__corner--${corner}`}
                    {...dragProps((from, dx) => resize(from, corner, dx))}
                />
            ))}
        </section>
    );
}
