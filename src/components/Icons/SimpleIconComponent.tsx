// src/components/Icons/SimpleIconComponent.tsx

import type { SimpleIcon as SimpleIconData } from "simple-icons";

interface Props {
    icon: SimpleIconData;

    size?: number;

    /** Color hexadecimal o `currentColor`. Por defecto, el color de la marca. */
    color?: string;
}

const HEX_COLOR = /^#?([0-9A-Fa-f]{6}|[0-9A-Fa-f]{3})$/;

export default function SimpleIconComponent({ icon, size = 16, color }: Readonly<Props>) {
    if (color && color !== "currentColor" && !HEX_COLOR.test(color)) {
        throw new Error(`Invalid color format: ${color}`);
    }

    const fill = color === "currentColor" ? color : `#${(color ?? icon.hex).replace(/^#/, "")}`;

    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            role="img"
            aria-hidden="true"
            fill={fill}
        >
            <path d={icon.path} />
        </svg>
    );
}
