// src/components/Moderation/ResizeHandle.tsx

import { type CSSProperties, type PointerEvent, useRef } from "react";

const KEY_STEP = 24;

interface Props {
    label: string;
    /** `vertical`: la línea entre las columnas, que se mueve a los lados. */
    orientation: "horizontal" | "vertical";
    style: CSSProperties;
    /** El tamaño actual, en píxeles, de lo que cambia. */
    value: number;
    onResize: (value: number) => void;
    /** Al soltar. */
    onEnd: () => void;
    /** Con las flechas del teclado. */
    onStep: (value: number) => void;
}

/** El hueco entre dos módulos, que se arrastra (o se mueve con las flechas) para cambiar su tamaño. */
export default function ResizeHandle({ label, orientation, style, value, onResize, onEnd, onStep }: Readonly<Props>) {
    const vertical = orientation === "vertical";
    const [less, more] = vertical ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];

    /** Dónde empieza el tamaño en la pantalla: el nuevo es la distancia del puntero hasta ahí. */
    const origin = useRef<number | null>(null);

    const getPosition = (event: PointerEvent) => (vertical ? event.clientX : event.clientY);

    function end() {
        if (origin.current === null) return;

        origin.current = null;
        onEnd();
    }

    return (
        <div
            role="separator"
            tabIndex={0}
            className={`moderation-resize moderation-resize--${orientation}`}
            style={style}
            aria-label={label}
            aria-orientation={orientation}
            aria-valuenow={Math.round(value)}
            onPointerDown={event => {
                if (event.button !== 0) return;

                event.currentTarget.setPointerCapture(event.pointerId);
                origin.current = getPosition(event) - value;
                onResize(value);
            }}
            onPointerMove={event => {
                if (origin.current !== null) onResize(getPosition(event) - origin.current);
            }}
            onPointerUp={end}
            onPointerCancel={end}
            onKeyDown={event => {
                if (event.key !== less && event.key !== more) return;

                event.preventDefault();
                onStep(value + (event.key === more ? KEY_STEP : -KEY_STEP));
            }}
        />
    );
}
