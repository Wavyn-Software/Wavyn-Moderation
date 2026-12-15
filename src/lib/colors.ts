// src/lib/colors.ts

type Rgb = [number, number, number];

/** Contraste mínimo para que el nombre se lea (3:1, el de WCAG AA para texto grande o en negrita). */
const MIN_CONTRAST = 3;

/** Admite `#rgb` y `#rrggbb`; devuelve null con cualquier otro formato. */
function parseHex(color: string): Rgb | null {
    let hex = color.replace("#", "").trim();

    if (hex.length === 3) {
        hex = [...hex].map(char => char + char).join("");
    }

    if (!/^[\da-f]{6}$/i.test(hex)) {
        return null;
    }

    const value = Number.parseInt(hex, 16);

    return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function toHex([r, g, b]: Rgb) {
    return `#${[r, g, b].map(channel => Math.round(channel).toString(16).padStart(2, "0")).join("")}`;
}

/** Luminancia relativa (WCAG 2.x). */
function luminance([r, g, b]: Rgb) {
    const [lr, lg, lb] = [r, g, b].map(channel => {
        const value = channel / 255;

        return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });

    return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

/** Contraste entre dos colores, de 1 (iguales) a 21 (negro sobre blanco). */
function contrast(a: Rgb, b: Rgb) {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);

    return (light + 0.05) / (dark + 0.05);
}

function invert([r, g, b]: Rgb): Rgb {
    return [255 - r, 255 - g, 255 - b];
}

/**
 * Color del nombre del autor sobre el fondo del mensaje: su propio color o su
 * color inverso. Se invierte solo si su color no se lee bien sobre el fondo y,
 * además, el inverso se lee mejor (con fondos de brillo medio a veces no es así).
 */
export function getAuthorColor(authorColor: string, backgroundColor: string) {
    const author = parseHex(authorColor);
    const background = parseHex(backgroundColor);

    if (!author || !background) {
        return authorColor;
    }

    const ownContrast = contrast(author, background);

    if (ownContrast >= MIN_CONTRAST) {
        return authorColor;
    }

    const inverted = invert(author);

    return contrast(inverted, background) > ownContrast ? toHex(inverted) : authorColor;
}

/**
 * Como getAuthorColor, pero siempre legible: si ni su color ni el inverso llegan al contraste mínimo (fondos de brillo
 * medio, como las burbujas rellenas con el color de un evento), blanco o negro, el que más contraste tenga.
 */
export function getReadableAuthorColor(authorColor: string, backgroundColor: string) {
    const color = getAuthorColor(authorColor, backgroundColor);
    const parsed = parseHex(color);
    const background = parseHex(backgroundColor);

    if (!parsed || !background || contrast(parsed, background) >= MIN_CONTRAST) {
        return color;
    }

    return contrast([255, 255, 255], background) >= contrast([0, 0, 0], background) ? "#ffffff" : "#000000";
}
