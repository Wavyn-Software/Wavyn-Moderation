// src/routes/api/moderation.ts

import { actions, HttpError, numericId, text } from "@/.server/http";
import * as Kick from "@/.server/kick";
import * as Twitch from "@/.server/twitch";
import * as YouTube from "@/.server/youtube";
import { PLATFORM_LABELS, Platform } from "@/shared/Platform";
import { isPlatform } from "@/shared/Profile";

const ID_REQUIRED = "El identificador del mensaje es obligatorio.";
const USER_REQUIRED = "El identificador del usuario es obligatorio.";
const CHANNEL_REQUIRED = "El canal es obligatorio.";

/**
 * Acciones de moderación. El canal lo envía la página (no se usa el guardado en el perfil): si se ha cambiado en otra
 * pestaña, la acción se aplica igualmente en el chat que se está viendo.
 */
export const action = actions({
    POST: async ({ user, body }) => {
        const { platform, action } = body;

        if (!isPlatform(platform)) throw new HttpError(400, "Esa plataforma no existe.");

        if (action === "deleteMessage") {
            const messageId = text(body.messageId, ID_REQUIRED);

            if (platform === Platform.Kick) return Kick.deleteMessage(user.id, messageId);
            if (platform === Platform.YouTube) return YouTube.deleteMessage(user.id, messageId);

            return Twitch.deleteMessage(user.id, numericId(body.channelId, CHANNEL_REQUIRED), messageId);
        }

        if (platform === Platform.Twitch && action === "automod") {
            if (body.decision !== "ALLOW" && body.decision !== "DENY") throw new HttpError(400, "La decisión no es válida.");

            return Twitch.resolveAutoMod(user.id, text(body.messageId, ID_REQUIRED), body.decision);
        }

        if (platform === Platform.YouTube)
            throw new HttpError(400, `Esa acción no está disponible en ${PLATFORM_LABELS[platform]}.`);

        const channelId = numericId(body.channelId, CHANNEL_REQUIRED);
        const userId = numericId(body.userId, USER_REQUIRED);

        if (platform === Platform.Twitch && action === "warn") {
            return Twitch.warnUser(user.id, channelId, userId, text(body.reason, "Debes indicar el motivo de la advertencia."));
        }

        // Se comprueba aquí, y no con un valor por defecto: sin duración, la plataforma banearía para siempre.
        if (action === "timeout" && typeof body.duration !== "number") throw new HttpError(400, "Falta la duración del timeout.");
        if (action !== "timeout" && action !== "ban") {
            throw new HttpError(400, `Esa acción no está disponible en ${PLATFORM_LABELS[platform]}.`);
        }

        const duration = action === "timeout" ? Number(body.duration) : undefined;
        const reason = body.reason ? text(body.reason, "El motivo no es válido.") : undefined;

        return (platform === Platform.Kick ? Kick : Twitch).banUser(user.id, channelId, userId, duration, reason);
    }
});
