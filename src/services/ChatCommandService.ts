// src/services/ChatCommandService.ts

import { apiRequest } from "@wavyn/core/lib/api";
import type { SendPlatform } from "@/services/ChatSendService";
import { type CommandResult, parseCommand } from "@/shared/ChatCommands";
import type { Channels } from "@/shared/Profile";

/** Ejecuta un comando del campo del chat (/title, /slow 30, /ban...) en el canal de cada plataforma. */
export async function runChatCommand(channels: Channels, platforms: SendPlatform[], text: string): Promise<CommandResult[]> {
    // Se lee aquí: la aplicación recibe el comando ya leído.
    const command = parseCommand(text.trim());
    if ("error" in command) throw new Error(command.error);

    const targets = platforms.flatMap(platform => {
        const channel = channels[platform];

        return channel ? [{ platform, channelId: channel.id, login: channel.login }] : [];
    });

    const response = await apiRequest<{ results: CommandResult[] }>("/api/chat/command", {
        method: "POST",
        body: { command, targets },
        fallbackError: "No se pudo ejecutar el comando."
    });

    return response.results;
}
