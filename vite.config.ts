import { fileURLToPath } from "node:url";

import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";

/** En desarrollo, la aplicación de escritorio (`pnpm desktop:dev`) sirve en 5190 las páginas de Vite y la API. */
export default defineConfig({
    plugins: [reactRouter()],
    // Ninguna variable de entorno llega a la página.
    envPrefix: [],
    resolve: {
        alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
        // @wavyn/core (de github.com/Wavyn-Software/Wavyn-Core) usa los paquetes de esta app: una sola copia de React.
        dedupe: ["react", "react-dom", "react-router", "lucide-react", "simple-icons", "react-colorful", "framer-motion"]
    },
    // @wavyn/core es código fuente (TypeScript y SCSS): se compila con la app, sin preempaquetarlo como las demás dependencias
    optimizeDeps: { exclude: ["@wavyn/core"] },
    server: { host: "127.0.0.1", port: 5194, strictPort: true }
});
