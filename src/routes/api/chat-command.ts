// src/routes/api/chat-command.ts

import { type CommandTarget, runCommand } from "@/.server/commands";
import { actions, HttpError, numericId, text } from "@/.server/http";
import { parseCommand } from "@/shared/ChatCommands";
import { Platform } from "@/shared/Platform";

/** Un comando del campo del chat (/title, /slow 30, /ban...) en los chats indicados: `{ results }`. */
export const action = actions({
    POST: async ({ user, body }) => {
        const command = parseCommand(text(body.text, "El comando no puede estar vacío."));
        if ("error" in command) throw new HttpError(400, command.error);

        const targets: CommandTarget[] = (Array.isArray(body.targets) ? body.targets : []).flatMap((item: unknown) => {
            const { platform, channelId, login } = (item ?? {}) as Record<string, unknown>;
            if (platform !== Platform.Twitch && platform !== Platform.Kick) return [];

            return [
                {
                    platform,
                    channelId: numericId(channelId, "El canal es obligatorio."),
                    login: text(login, "El canal es obligatorio.", 50)
                }
            ];
        });

        if (targets.length === 0) throw new HttpError(400, "Selecciona al menos un chat (Twitch o Kick).");

        return { results: await runCommand(user.id, targets, command) };
    }
});
