// El .env, con SENTRY_AUTH_TOKEN: Vite no lo carga antes de leer este archivo.
import "dotenv/config";

import { fileURLToPath } from "node:url";

import { reactRouter } from "@react-router/dev/vite";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import { defineConfig } from "vite";

import packageJson from "./package.json" with { type: "json" };

const release = `wavyn-moderation@${packageJson.version}`;
/** En el .env del PC que compila la aplicación, nunca en el repositorio. */
const sentryToken = process.env.SENTRY_AUTH_TOKEN;

/** En desarrollo, la aplicación de escritorio (`pnpm desktop:dev`) sirve en 5190 las páginas de Vite y la API. */
export default defineConfig({
    define: { __SENTRY_RELEASE__: JSON.stringify(release) },
    plugins: [
        reactRouter(),
        // Los source maps a Sentry, para que los errores muestren el código y no el minificado. No se quedan en build/client.
        ...(sentryToken
            ? [
                  sentryVitePlugin({
                      org: "xtomanuel",
                      project: "wavyn-moderation",
                      authToken: sentryToken,
                      release: { name: release, setCommits: false },
                      sourcemaps: { delete: true },
                      telemetry: false
                  })
              ]
            : [])
    ],
    build: { sourcemap: Boolean(sentryToken) },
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
