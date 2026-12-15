// src/hooks/useStableCallback.ts

import { useCallback, useLayoutEffect, useRef } from "react";

/** Una función que no cambia entre renders y siempre llama a la última versión: para los componentes con `memo`. */
export default function useStableCallback<A extends unknown[], R>(callback: (...args: A) => R): (...args: A) => R {
    const latest = useRef(callback);

    useLayoutEffect(() => {
        latest.current = callback;
    });

    return useCallback((...args: A) => latest.current(...args), []);
}
