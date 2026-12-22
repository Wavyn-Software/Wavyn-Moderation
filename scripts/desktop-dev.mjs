// scripts/desktop-dev.mjs
//
// `pnpm desktop:dev`: la aplicación de escritorio en desarrollo, sin instalarla y con los cambios al momento.
//
// - La interfaz, desde Vite (5194): los cambios de src/ se ven al instante (recarga en caliente).
// - La aplicación de Rust (desktop/), con `--dev --vite`: sirve en 5190 las páginas de Vite y la API, con los datos de
//   siempre (%APPDATA%\Wavyn-Moderation).
// - Al cambiar desktop/src, Cargo.toml o build.rs, se vuelve a compilar con la aplicación abierta. Si compila, se cierra
//   y se abre la nueva; si no, la que está abierta sigue funcionando. Se ejecuta una copia del exe (wavyn-moderation-dev.exe):
//   así Cargo puede reemplazar wavyn-moderation.exe mientras está abierta.
//
// Ctrl+C cierra Vite y la aplicación.

import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, watch } from "node:fs";
import net from "node:net";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const desktop = fileURLToPath(new URL("../desktop", import.meta.url));
const built = fileURLToPath(new URL("../desktop/target/debug/wavyn-moderation.exe", import.meta.url));
const running = fileURLToPath(new URL("../desktop/target/debug/wavyn-moderation-dev.exe", import.meta.url));
const reactRouter = fileURLToPath(new URL("../node_modules/@react-router/dev/bin.cjs", import.meta.url));

const VITE_PORT = 5194;
const APP_PORT = 5190;
/** Espera tras el último cambio antes de compilar (al guardar se escriben varios archivos). */
const DEBOUNCE_MS = 400;

const log = message => console.log(`\x1b[36m[desktop:dev]\x1b[0m ${message}`);

let vite = null;
let app = null;
let building = false;
let pending = false;
let closing = false;

/** Si algo escucha en el puerto. */
function portOpen(port) {
    return new Promise(resolve => {
        const socket = net.connect(port, "127.0.0.1");
        socket.once("connect", () => {
            socket.destroy();
            resolve(true);
        });
        socket.once("error", () => resolve(false));
    });
}

async function waitFor(condition, timeoutMs) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
        if (await condition()) return true;
        await new Promise(resolve => setTimeout(resolve, 250));
    }
    return false;
}

/** Cierra un proceso y los que abrió (WebView2), y espera a que termine (hasta 10 s). */
async function killTree(child) {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exited = new Promise(resolve => child.once("exit", resolve));
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 10_000))]);
}

/** Windows tarda un momento en soltar el exe de un proceso cerrado: se reintenta la copia unos segundos. */
async function copyExe() {
    for (let attempt = 0; ; attempt++) {
        try {
            copyFileSync(built, running);
            return true;
        } catch (error) {
            if (attempt >= 40) {
                log(`No se ha podido copiar el exe (${error.code ?? error.message}).`);
                return false;
            }
            await new Promise(resolve => setTimeout(resolve, 250));
        }
    }
}

function cargoBuild() {
    log("Compilando la aplicación de Rust...");
    const result = spawnSync("cargo", ["build"], { cwd: desktop, stdio: "inherit", shell: true });
    return result.status === 0;
}

async function startApp() {
    if (app) {
        log("Cerrando la aplicación...");
        const previous = app;
        app = null;
        await killTree(previous);
        // Que suelte los puertos antes de abrir la nueva (una sola instancia)
        await waitFor(async () => !(await portOpen(APP_PORT)), 10_000);
    }
    if (!(await copyExe())) {
        log("No se abre la nueva versión: se vuelve a intentar al guardar.");
        return;
    }
    log("Abriendo la aplicación (--dev --vite)...");
    const child = spawn(running, ["--dev", "--vite"], { cwd: desktop, stdio: "inherit" });
    child.on("exit", code => {
        if (app === child && !closing) {
            app = null;
            log(`La aplicación se ha cerrado (código ${code}). Se vuelve a abrir al cambiar el código de Rust.`);
        }
    });
    app = child;
}

async function rebuild() {
    if (building) {
        pending = true;
        return;
    }
    building = true;
    do {
        pending = false;
        if (cargoBuild()) {
            await startApp();
        } else {
            log("No compila: sigue abierta la versión anterior. Se vuelve a intentar al guardar.");
        }
    } while (pending && !closing);
    building = false;
}

function watchRust() {
    let timer = null;
    const changed = file => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            log(`Cambio en ${file}.`);
            void rebuild();
        }, DEBOUNCE_MS);
    };
    watch(`${desktop}/src`, { recursive: true }, (_event, file) => {
        if (file) changed(`desktop/src/${file.replaceAll("\\", "/")}`);
    });
    for (const file of ["Cargo.toml", "build.rs"]) {
        watch(`${desktop}/${file}`, () => changed(`desktop/${file}`));
    }
}

async function shutdown() {
    if (closing) return;
    closing = true;
    log("Cerrando...");
    await Promise.all([killTree(app), killTree(vite)]);
    process.exit(0);
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());

if (await portOpen(APP_PORT)) {
    log(`El puerto ${APP_PORT} está ocupado: cierra Wavyn (la instalada o la de otro desktop:dev) y vuelve a lanzarlo.`);
    process.exit(1);
}

if (await portOpen(VITE_PORT)) {
    log(`Vite ya está en marcha en ${VITE_PORT} (pnpm dev): se usa ese.`);
} else {
    log("Arrancando Vite...");
    vite = spawn(process.execPath, [reactRouter, "dev"], { cwd: root, stdio: "inherit" });
    vite.on("exit", code => {
        if (!closing) {
            log(`Vite se ha cerrado (código ${code}).`);
            void shutdown();
        }
    });
    if (!(await waitFor(() => portOpen(VITE_PORT), 60_000))) {
        log("Vite no ha arrancado en un minuto.");
        await shutdown();
    }
}

watchRust();
await rebuild();
