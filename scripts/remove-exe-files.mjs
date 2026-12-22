// scripts/remove-exe-files.mjs

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const RELEASE_DIRECTORY = path.resolve(__dirname, "..", "release");

// Solo:
// Wavyn - Moderation Setup X.Y.Z.exe
// Wavyn - Moderation Setup X.Y.Z.exe.blockmap
const installerPattern = /^Wavyn - Moderation Setup \d+\.\d+\.\d+\.exe(?:\.blockmap)?$/i;

if (!fs.existsSync(RELEASE_DIRECTORY)) {
    console.log(`ℹ️ No existe el directorio release: ${RELEASE_DIRECTORY}`);
    process.exit(0);
}

const files = fs.readdirSync(RELEASE_DIRECTORY);

let removedCount = 0;

for (const fileName of files) {
    if (!installerPattern.test(fileName)) {
        continue;
    }

    const filePath = path.join(RELEASE_DIRECTORY, fileName);

    if (!fs.statSync(filePath).isFile()) {
        continue;
    }

    fs.rmSync(filePath, {
        force: true
    });

    console.log(`🗑️ Eliminado: ${fileName}`);
    removedCount++;
}

if (removedCount === 0) {
    console.log("ℹ️ No se encontraron instaladores para eliminar.");
} else {
    console.log(`✅ Se eliminaron ${removedCount} archivo(s).`);
}
