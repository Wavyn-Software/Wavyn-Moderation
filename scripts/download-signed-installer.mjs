// scripts/download-signed-installer.mjs
//
// Descarga a release/ el instalador firmado que .github/workflows/installer.yml ha añadido a la release de esta versión,
// y comprueba que ha llegado entero y que Windows da su firma por buena. Después, dist-new-version.mjs lo publica como
// los que se empaquetan en este equipo.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const { version } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

const REPOSITORY = "Wavyn-Software/Wavyn-Moderation";
const releaseDirectory = path.join(root, "release");
const installer = path.join(releaseDirectory, `Wavyn - Moderation Setup ${version}.exe`);

const response = await fetch(`https://api.github.com/repos/${REPOSITORY}/releases/tags/v${version}`, {
    headers: { Accept: "application/vnd.github+json" }
});
if (!response.ok) throw new Error(`No se ha podido leer la release v${version}: HTTP ${response.status}.`);

const { assets } = await response.json();
const asset = assets.find(({ name }) => name.endsWith(".exe"));
if (!asset) {
    throw new Error(
        `La release v${version} no tiene instalador firmado. Créalo en https://github.com/${REPOSITORY}/actions/workflows/installer.yml`
    );
}

console.log(`⬇️ Descargando: ${asset.name}`);
const download = await fetch(asset.browser_download_url);
if (!download.ok) throw new Error(`No se ha podido descargar el instalador: HTTP ${download.status}.`);
const content = Buffer.from(await download.arrayBuffer());

const digest = `sha256:${createHash("sha256").update(content).digest("hex")}`;
if (content.length !== asset.size || (asset.digest && asset.digest !== digest)) {
    throw new Error("El instalador descargado no es igual que el de la release.");
}

// Con otro nombre hasta comprobarlo: dist-new-version.mjs publica el que encuentre con el suyo
const pending = `${installer}.pending.exe`;
fs.mkdirSync(releaseDirectory, { recursive: true });
fs.writeFileSync(pending, content);

try {
    const command =
        "$s = Get-AuthenticodeSignature -LiteralPath $env:INSTALLER; " +
        "$v = (Get-Item -LiteralPath $env:INSTALLER).VersionInfo.ProductVersion; " +
        "@{ status = $s.Status.ToString(); signer = $s.SignerCertificate.Subject; version = $v } | ConvertTo-Json -Compress";
    const {
        status,
        signer,
        version: signedVersion
    } = JSON.parse(
        // Sin PSModulePath: abierto desde PowerShell 7, Windows PowerShell cargaría los módulos del otro
        execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], {
            encoding: "utf8",
            env: { ...process.env, INSTALLER: pending, PSModulePath: undefined }
        })
    );
    if (status !== "Valid") throw new Error(`La firma del instalador no es válida: ${status}.`);
    if (signedVersion?.trim() !== version) throw new Error(`El instalador es de la v${signedVersion}, no de la v${version}.`);

    fs.renameSync(pending, installer);
    console.log(`🔏 Firmado por: ${signer}`);
} finally {
    fs.rmSync(pending, { force: true });
}

// La versión empaquetada, como package-desktop.mjs
fs.writeFileSync(path.join(releaseDirectory, "latest.yml"), `version: ${version}\n`);

console.log(`✅ Instalador: ${installer}`);
