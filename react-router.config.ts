import type { Config } from "@react-router/dev/config";

/**
 * Solo la página (SPA): la aplicación de escritorio (desktop/, en Rust) sirve build/client y la API (/api,
 * desktop/src/server). El documento se genera en el build, sin datos: los pide cada página al cargarse.
 */
export default {
    appDirectory: "src",
    buildDirectory: "build",
    ssr: false,
    routeDiscovery: { mode: "initial" }
} satisfies Config;
