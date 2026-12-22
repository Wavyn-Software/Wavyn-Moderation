import { fileURLToPath } from "node:url";

import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";

/** En desarrollo, la aplicación de escritorio (`pnpm desktop:dev`) sirve en 5190 las páginas de Vite y la API. */
export default defineConfig({
    plugins: [reactRouter()],
    // Ninguna variable de entorno llega a la página.
    envPrefix: [],
    resolve: {
        alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) }
    },
    server: { host: "127.0.0.1", port: 5194, strictPort: true }
});
