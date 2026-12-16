// src/hooks/useImageColor.ts

import { useEffect, useState } from "react";

const SIZE = 32;
const HUES = 18;

/** El color de cada imagen; null si no tiene ninguno que destaque o no se ha podido leer. */
const colors = new Map<string, Promise<string | null>>();

/** El tono que más se ve, sin contar lo transparente, lo gris y lo casi negro o casi blanco. */
function getMainColor(pixels: Uint8ClampedArray): string | null {
    const hues = Array.from({ length: HUES }, () => ({ weight: 0, red: 0, green: 0, blue: 0 }));
    let total = 0;

    for (let index = 0; index < pixels.length; index += 4) {
        const [red, green, blue, alpha] = pixels.subarray(index, index + 4);
        const max = Math.max(red, green, blue);
        const chroma = max - Math.min(red, green, blue);

        if (alpha < 128 || max < 50 || chroma < 40) continue;

        const sector =
            max === red ? (green - blue) / chroma + 6 : max === green ? (blue - red) / chroma + 2 : (red - green) / chroma + 4;
        const hue = hues[Math.floor(((sector % 6) / 6) * HUES)];

        hue.weight += chroma;
        hue.red += red * chroma;
        hue.green += green * chroma;
        hue.blue += blue * chroma;
        total++;
    }

    // Un logo en blanco y negro con cuatro puntos de color no es de ese color.
    if (total < SIZE * SIZE * 0.03) return null;

    const { weight, red, green, blue } = hues.reduce((best, hue) => (hue.weight > best.weight ? hue : best));

    return `rgb(${[red, green, blue].map(value => Math.round(value / weight)).join(" ")})`;
}

async function loadColor(url: string): Promise<string | null> {
    // Sin la caché: la copia de la propia <img> no siempre se puede leer desde otro dominio.
    const response = await fetch(url, { cache: "no-store", referrerPolicy: "no-referrer" });
    if (!response.ok) return null;

    const objectUrl = URL.createObjectURL(await response.blob());

    try {
        const image = new Image();

        image.src = objectUrl;
        await image.decode();

        const canvas = document.createElement("canvas");

        canvas.width = SIZE;
        canvas.height = SIZE;

        const context = canvas.getContext("2d");
        if (!context) return null;

        context.drawImage(image, 0, 0, SIZE, SIZE);

        return getMainColor(context.getImageData(0, 0, SIZE, SIZE).data);
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}

/**
 * El color principal de una imagen, para el logo de un canal: las API de las plataformas no dan el de su perfil. Mientras
 * no se sabe, o si no tiene, `fallback`.
 */
export default function useImageColor(url: string | undefined, fallback: string): string {
    const [color, setColor] = useState<string | null>(null);

    useEffect(() => {
        if (!url) return setColor(null);

        let active = true;
        let pending = colors.get(url);

        if (!pending) {
            pending = loadColor(url).catch(() => null);
            colors.set(url, pending);
        }

        void pending.then(result => {
            if (active) setColor(result);
        });

        return () => {
            active = false;
        };
    }, [url]);

    return color ?? fallback;
}
