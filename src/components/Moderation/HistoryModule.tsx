// src/components/Moderation/HistoryModule.tsx

import { Gavel, List, type LucideIcon, MessageSquare, Settings } from "lucide-react";

import { t } from "@wavyn/core/i18n";
import LogEntries from "@/components/Moderation/LogEntries";
import Select from "@wavyn/core/components/ui/Select";
import type useModerationLog from "@/hooks/useModerationLog";
import { signInUrl } from "@/lib/providers";
import type { ModerationCategory } from "@/shared/ModerationLog";
import { Platform } from "@wavyn/core/shared/Platform";

type ModerationLog = ReturnType<typeof useModerationLog>;

const FILTERS: { value: ModerationCategory | ""; label: string; icon: LucideIcon }[] = [
    {
        value: "",
        icon: List,
        get label() {
            return t("moderation.historyModule.all");
        }
    },
    {
        value: "sanctions",
        icon: Gavel,
        get label() {
            return t("userCard.sanctions");
        }
    },
    {
        value: "messages",
        icon: MessageSquare,
        get label() {
            return t("userCard.messages");
        }
    },
    {
        value: "channel",
        icon: Settings,
        get label() {
            return t("moderation.historyModule.settings");
        }
    }
];

/** Qué parte del historial se ve. */
interface FilterProps {
    log: ModerationLog;
    /** Lo elegido, para guardarlo. */
    onChange: (category: ModerationCategory | "") => void;
}

export function HistoryFilter({ log, onChange }: Readonly<FilterProps>) {
    return (
        <Select
            size="sm"
            label={t("moderation.historyModule.whatToShowInTheHistory")}
            value={log.category ?? ""}
            options={FILTERS}
            onChange={value => {
                log.changeCategory(value || undefined);
                onChange(value);
            }}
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
                    {t("moderation.history.reconnectWhy")}{" "}
                    <a href={signInUrl(Platform.Twitch)}>{t("moderation.reconnectAccount")}</a>.
                </p>
            )}

            <LogEntries
                log={log}
                empty={t("moderation.historyModule.thereAreNoSavedModerationActions")}
            />
        </div>
    );
}
