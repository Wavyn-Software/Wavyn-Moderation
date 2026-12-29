// scripts/dist-new-version.mjs
//
// Publica una nueva versión: comprueba el último commit de dev, integra dev en main,
// sube el instalador por SFTP y avisa por Redis a las apps abiertas.
//
// Con --check solo comprueba que el último commit de dev sea el del workflow Auto Version Bump, sin contar los
// [skip ci], que no suben la versión
// (y que el repositorio local esté en ese commit). Se ejecuta antes de empaquetar para no
// gastar un build en una versión sin subir.

import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import packageJson from "../package.json" with { type: "json" };
import WebSocket from "ws";
import SftpClient from "ssh2-sftp-client";

const wavynAppGithubToken = process.env.WAVYN_APP_GITHUB_TOKEN;

const wavynAppSftpHost = process.env.WAVYN_APP_SFTP_HOST;
const wavynAppSftpPort = Number(process.env.WAVYN_APP_SFTP_PORT ?? 22);
const wavynAppSftpUser = process.env.WAVYN_APP_SFTP_USER;
const wavynAppSftpPassword = process.env.WAVYN_APP_SFTP_PASSWORD;
const wavynAppSftpDirectory = process.env.WAVYN_MODERATION_SFTP_DIRECTORY;

const redisWsUrl = process.env.REDIS_WS_URL;
const redisToken = process.env.REDIS_TOKEN;

const GITHUB_REPOSITORY = execFileSync("git", ["config", "--get", "remote.origin.url"], { encoding: "utf8" })
    .trim()
    .replace(/^git@github\.com:/, "")
    .replace(/^https:\/\/github\.com\//, "")
    .replace(/\.git$/, "");

if (!wavynAppGithubToken) {
    throw new Error("Falta WAVYN_APP_GITHUB_TOKEN.");
}

const checkOnly = process.argv.includes("--check");

// Autor de los commits del workflow Auto Version Bump.
const VERSION_BOT_LOGIN = "actions-user";

const version = packageJson.version;

if (!version) {
    throw new Error("No se ha encontrado la versión en package.json.");
}

const installerPath = path.resolve("release", `Wavyn - Moderation Setup ${version}.exe`);

function verifyInstaller() {
    if (fs.existsSync(installerPath)) {
        console.log(`📁 Instalador: ${installerPath}`);
        return;
    }

    // scripts/package-desktop.mjs writes the version it packaged in latest.yml: if package.json changed while packaging
    // (e.g. a pull of the Auto Version Bump commit), the installer has the old version.
    const latestPath = path.resolve("release", "latest.yml");
    const builtVersion = fs.existsSync(latestPath) ? /^version:\s*(\S+)/m.exec(fs.readFileSync(latestPath, "utf8"))?.[1] : null;

    if (builtVersion && builtVersion !== version) {
        throw new Error(
            `Se ha empaquetado la v${builtVersion} pero package.json ahora es v${version}: la versión cambió durante el empaquetado. Vuelve a ejecutar pnpm desktop:dist.`
        );
    }

    throw new Error(`No se ha encontrado el instalador: ${installerPath}`);
}

console.log(`📦 Versión: ${version}`);

const githubHeaders = {
    Authorization: `Bearer ${wavynAppGithubToken}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28"
};

async function githubRequest(url, options = {}) {
    const response = await fetch(url, {
        ...options,
        headers: {
            ...githubHeaders,
            ...(options.headers ?? {})
        }
    });

    const text = await response.text();

    let data;

    try {
        data = text ? JSON.parse(text) : null;
    } catch {
        data = text;
    }

    if (!response.ok) {
        throw new Error(`GitHub HTTP ${response.status}: ${typeof data === "string" ? data : JSON.stringify(data)}`);
    }

    return data;
}

async function mergeDevIntoMain() {
    console.log("🔎 Comprobando si dev ya está integrado en main...");

    const comparison = await githubRequest(`https://api.github.com/repos/${GITHUB_REPOSITORY}/compare/main...dev`);

    console.log(`📊 Commits de dev que faltan en main: ${comparison.ahead_by}`);

    if (comparison.ahead_by === 0) {
        console.log("✅ dev ya está integrado en main. No es necesario crear otro PR.");
        return;
    }

    console.log("🔀 Creando Pull Request dev → main...");

    const pr = await githubRequest(`https://api.github.com/repos/${GITHUB_REPOSITORY}/pulls`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            title: `Release v${version}`,
            body: `Release de Wavyn-Moderation v${version}.`,
            head: "dev",
            base: "main"
        })
    });

    console.log(`✅ Pull Request creado: #${pr.number}`);

    console.log(`🔀 Haciendo merge del PR #${pr.number}...`);

    const merge = await githubRequest(`https://api.github.com/repos/${GITHUB_REPOSITORY}/pulls/${pr.number}/merge`, {
        method: "PUT",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            merge_method: "merge"
        })
    });

    if (!merge.merged) {
        throw new Error(`GitHub no pudo hacer merge del PR: ${merge.message}`);
    }

    console.log(`✅ PR #${pr.number} mergeado en main.`);
}

async function uploadInstaller() {
    console.log("⬆️ Subiendo instalador por SFTP...");

    const sftp = new SftpClient();

    try {
        await sftp.connect({
            host: wavynAppSftpHost,
            port: wavynAppSftpPort,
            username: wavynAppSftpUser,
            password: wavynAppSftpPassword
        });

        console.log(`🔌 Conectado por SFTP a ${wavynAppSftpHost}:${wavynAppSftpPort}`);

        const fileName = path.basename(installerPath);
        const remotePath = `${wavynAppSftpDirectory}/${fileName}`;

        if (!(await sftp.exists(wavynAppSftpDirectory))) {
            console.log(`📁 Creando directorio remoto: ${wavynAppSftpDirectory}`);

            await sftp.mkdir(wavynAppSftpDirectory, true);
        }

        // Buscar instaladores anteriores
        const files = await sftp.list(wavynAppSftpDirectory);

        for (const file of files) {
            if (file.type === "-" && file.name.toLowerCase().endsWith(".exe")) {
                console.log(`🗑️ Eliminando instalador anterior: ${file.name}`);

                await sftp.delete(`${wavynAppSftpDirectory}/${file.name}`);
            }
        }

        // Subir nuevo instalador
        console.log(`⬆️ Subiendo: ${fileName}`);

        await sftp.put(installerPath, remotePath);

        console.log(`✅ Instalador subido: ${remotePath}`);
    } finally {
        await sftp.end();
    }
}

async function verifyLastDevCommit() {
    console.log("🔎 Comprobando el último commit de dev...");

    const commits = await githubRequest(`https://api.github.com/repos/${GITHUB_REPOSITORY}/commits?sha=dev&per_page=100`);

    if (!Array.isArray(commits) || commits.length === 0) {
        throw new Error("No se encontraron commits en la rama dev.");
    }

    const commitSha = commits[0].sha;

    // Los [skip ci] (documentación...) no pasan por el workflow: cuenta el anterior a ellos
    const versioned = commits.find(({ commit }) => !commit.message.includes("[skip ci]"));

    const authorLogin = versioned?.author?.login ?? null;

    console.log(`📝 Último commit de dev: ${commitSha}`);

    if (versioned && versioned.sha !== commitSha) {
        console.log(`📝 Último sin [skip ci]: ${versioned.sha}`);
    }

    console.log(`👤 Autor GitHub: ${authorLogin ?? "desconocido"}`);

    if (authorLogin !== VERSION_BOT_LOGIN) {
        throw new Error(
            `El último commit de dev (sin contar los [skip ci]) no es del bot de versiones (${VERSION_BOT_LOGIN}). Autor: ${authorLogin ?? "desconocido"}. Espera a que termine el workflow Auto Version Bump y haz pull.`
        );
    }

    const headCommit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();

    if (headCommit !== commitSha) {
        throw new Error(`El repositorio local (${headCommit}) no coincide con dev en GitHub (${commitSha}). Haz pull.`);
    }

    console.log(`✅ El último commit de dev con versión pertenece a ${VERSION_BOT_LOGIN}.`);
}

async function publishUpdate() {
    const fileName = path.basename(installerPath);

    const message = JSON.stringify({
        channel: "wavyn-moderation:update",
        message: JSON.stringify({
            type: "update.available",
            fileName,
            version: version,
            timestamp: Date.now()
        })
    });

    await new Promise((resolve, reject) => {
        const ws = new WebSocket(`${redisWsUrl}/?mode=pub&token=${encodeURIComponent(redisToken)}`);

        ws.once("open", () => {
            ws.send(message, error => {
                if (error) {
                    reject(error);
                    return;
                }

                console.log("📡 Actualización publicada en Redis.");
                ws.close();
                resolve();
            });
        });

        ws.once("error", reject);
    });
}

async function main() {
    if (checkOnly) {
        await verifyLastDevCommit();
        return;
    }

    console.log(`🚀 Publicando Wavyn-Moderation v${version}...`);

    verifyInstaller();

    await verifyLastDevCommit();

    await mergeDevIntoMain();

    await uploadInstaller();

    await publishUpdate();

    console.log(`🎉 Wavyn-Moderation v${version} publicada correctamente.`);
}

try {
    await main();
} catch (error) {
    // Sin traza: el mensaje ya dice qué hacer. El código de salida detiene desktop:dist.
    console.log("");
    console.log(`⏹️ Proceso detenido: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
}
