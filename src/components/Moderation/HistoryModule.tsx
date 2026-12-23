// src/components/Moderation/HistoryModule.tsx

import LogEntries from "@/components/Moderation/LogEntries";
import Select from "@wavyn/core/components/ui/Select";
import type useModerationLog from "@/hooks/useModerationLog";
import { signInUrl } from "@/lib/providers";
import type { ModerationCategory } from "@/shared/ModerationLog";
import { Platform } from "@wavyn/core/shared/Platform";

type ModerationLog = ReturnType<typeof useModerationLog>;

const FILTERS: { value: ModerationCategory | ""; label: string }[] = [
    { value: "", label: "Todo" },
    { value: "sanctions", label: "Sanciones" },
    { value: "messages", label: "Mensajes" },
    { value: "channel", label: "Ajustes" }
];

/** Qué parte del historial se ve. */
export function HistoryFilter({ log }: Readonly<{ log: ModerationLog }>) {
    return (
        <Select
            size="sm"
            label="Qué mostrar en el historial"
            value={log.category ?? ""}
            options={FILTERS}
            onChange={value => log.changeCategory(value || undefined)}
        />
    );
}

interface Props {
    log: ModerationLog;
    /** A la cuenta de Twitch le falta el permiso para saber quién hace cada cosa. */
    limited: boolean;
}

/** Quién ha hecho qué en el canal: baneos, mensajes borrados, modos del chat… */
export default function HistoryModule({ log, limited }: Readonly<Props>) {
    return (
        <div className="moderation-scroll">
            {limited && (
                <p className="moderation-notice">
                    Para ver y guardar todas las acciones de Twitch, con quién las hace,{" "}
                    <a href={signInUrl(Platform.Twitch)}>vuelve a conectar tu cuenta</a>.
                </p>
            )}

            <LogEntries
                log={log}
                empty="Todavía no hay ninguna acción de moderación guardada."
            />
        </div>
    );
}
