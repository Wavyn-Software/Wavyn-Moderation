import type { Config } from "@react-router/dev/config";

/** Con servidor: las rutas de /api (src/routes/api) llevan el inicio de sesión y las llamadas a las plataformas. */
export default {
    appDirectory: "src",
    buildDirectory: "build",
    ssr: true
} satisfies Config;
