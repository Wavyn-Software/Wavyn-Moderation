// src/services/ChatCommandService.ts

import { apiRequest } from "@wavyn/core/lib/api";
import type { ChatCommand, CommandResult } from "@wavyn/core/lib/chat/chatCommands";
import type { SendPlatform } from "@wavyn/core/lib/chat/send";
import { t } from "@wavyn/core/i18n";
import type { Channels } from "@/shared/Profile";

/** Ejecuta un comando ya leído (en Wavyn-Core) en el canal de cada plataforma. */
export async function runChatCommand(
    channels: Channels,
    platforms: SendPlatform[],
    command: ChatCommand
): Promise<CommandResult[]> {
    const targets = platforms.flatMap(platform => {
        const channel = channels[platform];

        return channel ? [{ platform, channelId: channel.id, login: channel.login }] : [];
    });

    const response = await apiRequest<{ results: CommandResult[] }>("/api/chat/command", {
        method: "POST",
        body: { command, targets },
        fallbackError: t("chatComposer.couldntRunTheCommand")
    });

    return response.results;
}
