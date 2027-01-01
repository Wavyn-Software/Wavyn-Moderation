/**
 * Packages the desktop app: the page (pnpm build, build/client), the exe (desktop/, cargo build --release, with the
 * server inside) and the icons, into release/"Wavyn - Moderation Setup X.Y.Z.exe" with NSIS
 * (installer/wavyn.nsi).
 *
 * --installer-only: only the installer, from the page and the exe already built.
 *
 * To sign it (.github/workflows/installer.yml), in two steps, as what the installer carries has to be signed before:
 *   --unsigned: builds everything and leaves the exe and the uninstaller in dist/unsigned, without the installer.
 *   --signed=<folder>: only the installer, with the exe and the uninstaller of that folder, already signed.
 *
 * makensis is looked up in MAKENSIS, the PATH and the NSIS installation (winget install NSIS.NSIS).
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const { version } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

const APP_EXE = "Wavyn - Moderation.exe";
const stage = path.join(root, "dist", "desktop");
const releaseDirectory = path.join(root, "release");
const installer = path.join(releaseDirectory, `Wavyn - Moderation Setup ${version}.exe`);
const UNINSTALLER = `Uninstall ${path.parse(APP_EXE).name}.exe`;
const unsigned = process.argv.includes("--unsigned");
const unsignedDirectory = path.join(root, "dist", "unsigned");
const signedArgument = process.argv.find(arg => arg.startsWith("--signed="))?.slice("--signed=".length);
const signedDirectory = signedArgument && path.resolve(signedArgument);
const installerOnly = Boolean(signedDirectory) || process.argv.includes("--installer-only");

function run(command, args, options = {}) {
    const result = spawnSync(command, args, { cwd: root, stdio: "inherit", ...options });
    if (result.status !== 0) throw new Error(`${path.basename(command)} ${args.join(" ")} ha fallado.`);
}

/** cargo of rustup, also when the terminal was opened before installing it. */
function findCargo() {
    const rustup = path.join(os.homedir(), ".cargo", "bin", "cargo.exe");
    return fs.existsSync(rustup) ? rustup : "cargo";
}

function findMakensis() {
    const candidates = [process.env.MAKENSIS];
    try {
        candidates.push(...execFileSync("where.exe", ["makensis"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split(/\r?\n/));
    } catch {
        // Not in the PATH
    }
    for (const programFiles of [process.env["ProgramFiles(x86)"], process.env.ProgramFiles]) {
        if (programFiles) candidates.push(path.join(programFiles, "NSIS", "makensis.exe"));
    }
    const found = candidates.map(candidate => candidate?.trim()).find(candidate => candidate && fs.existsSync(candidate));
    if (!found) throw new Error("No se ha encontrado makensis. Instala NSIS (winget install NSIS.NSIS) o indica su ruta en MAKENSIS.");
    return found;
}

console.log(`📦 Empaquetando Wavyn - Moderation v${version}`);

if (!installerOnly) {
    console.log("🌐 Compilando la página...");
    run(process.execPath, [path.join(root, "node_modules", "@react-router", "dev", "bin.cjs"), "build"]);

    console.log("🦀 Compilando la aplicación...");
    run(findCargo(), ["build", "--release", "--locked"], { cwd: path.join(root, "desktop") });
}

console.log("📁 Preparando los archivos...");
fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(stage, { recursive: true });
fs.copyFileSync(path.join(root, "desktop", "target", "release", "wavyn-moderation.exe"), path.join(stage, APP_EXE));
if (signedDirectory) fs.copyFileSync(path.join(signedDirectory, APP_EXE), path.join(stage, APP_EXE));
fs.cpSync(path.join(root, "build", "client"), path.join(stage, "web"), { recursive: true });
fs.cpSync(path.join(root, "icons"), path.join(stage, "icons"), { recursive: true });

console.log("🛠️ Creando el instalador...");
fs.mkdirSync(releaseDirectory, { recursive: true });
const makensisArguments = ["/V2", `/DVERSION=${version}`, `/DSOURCE=${stage}`];
const script = path.join(root, "installer", "wavyn.nsi");

if (unsigned) {
    // NSIS only writes the uninstaller while making an installer: this one is thrown away
    fs.rmSync(unsignedDirectory, { recursive: true, force: true });
    fs.mkdirSync(unsignedDirectory, { recursive: true });
    const discarded = path.join(root, "dist", "discarded.exe");
    const uninstaller = path.join(unsignedDirectory, UNINSTALLER);
    run(findMakensis(), [...makensisArguments, `/DOUTFILE=${discarded}`, `/DEXPORT_UNINSTALLER=${uninstaller}`, script]);
    fs.rmSync(discarded);
    fs.copyFileSync(path.join(stage, APP_EXE), path.join(unsignedDirectory, APP_EXE));
    console.log(`✅ Listo para firmar: ${unsignedDirectory}`);
    process.exit(0);
}

if (signedDirectory) makensisArguments.push(`/DSIGNED_UNINSTALLER=${path.join(signedDirectory, UNINSTALLER)}`);
run(findMakensis(), [...makensisArguments, `/DOUTFILE=${installer}`, script]);

// The version packaged: dist-new-version.mjs stops if package.json changed meanwhile
fs.writeFileSync(path.join(releaseDirectory, "latest.yml"), `version: ${version}\n`);

console.log(`✅ Instalador: ${installer}`);
