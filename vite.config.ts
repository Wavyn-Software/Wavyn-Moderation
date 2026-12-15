import { fileURLToPath } from "node:url";

import { reactRouter } from "@react-router/dev/vite";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
    // En desarrollo, el servidor lee el .env de process.env como en producción. Lo que ya esté definido tiene prioridad.
    process.env = { ...loadEnv(mode, process.cwd(), ""), ...process.env };

    return {
        plugins: [reactRouter()],
        // Ninguna variable de entorno llega al navegador.
        envPrefix: [],
        resolve: {
            alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) }
        },
        server: { port: 5190, strictPort: true }
    };
});
