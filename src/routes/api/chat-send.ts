// src/routes/api/chat-send.ts

import { actions, HttpError, numericId, text } from "@/.server/http";
import * as Kick from "@/.server/kick";
import * as Twitch from "@/.server/twitch";
import * as YouTube from "@/.server/youtube";
import { Platform } from "@/shared/Platform";
import { isPlatform } from "@/shared/Profile";

/** Envía un mensaje al chat de una plataforma o responde a otro (`replyTo`). */
export const action = actions({
    POST: async ({ user, body }) => {
        const { platform } = body;

        if (!isPlatform(platform)) throw new HttpError(400, "Esa plataforma no existe.");

        const message = text(body.text, "El mensaje no puede estar vacío.");

        if (platform === Platform.YouTube) {
            return YouTube.sendMessage(user.id, text(body.liveChatId, "No se conoce el chat en directo de YouTube."), message);
        }

        const channelId = numericId(body.channelId, "El canal es obligatorio.");
        const replyTo = body.replyTo ? text(body.replyTo, "El mensaje al que respondes no es válido.") : undefined;

        if (platform === Platform.Kick) return Kick.sendMessage(user.id, channelId, message, replyTo);

        await Twitch.sendMessage(user.id, channelId, message, replyTo);
    }
});
