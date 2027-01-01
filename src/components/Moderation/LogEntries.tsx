// src/components/Moderation/LogEntries.tsx

import { History } from "lucide-react";
import ModerationLogList from "@wavyn/core/components/Moderation/ModerationLogList";
import { t } from "@wavyn/core/i18n";
import StableLabel from "@wavyn/core/components/ui/StableLabel";
import type useModerationLog from "@/hooks/useModerationLog";

interface Props {
    log: ReturnType<typeof useModerationLog>;
    /** Lo que se dice si no hay nada guardado. */
    empty: string;
}

/** Lo guardado, con lo más reciente primero y el botón para ver lo anterior. */
export default function LogEntries({ log, empty }: Readonly<Props>) {
    const { entries, more, loading, errors, loadMore } = log;

    return (
        <>
            {errors.map(error => (
                <p
                    key={error}
                    className="moderation-notice"
                >
                    {error}
                </p>
            ))}

            {entries.length > 0 ? (
                <ModerationLogList entries={entries} />
            ) : (
                <p className="moderation-empty">{loading ? t("moderation.logEntries.loadingTheHistory") : empty}</p>
            )}

            {more && (
                <button
                    type="button"
                    className="panel-button moderation-more"
                    disabled={loading}
                    onClick={loadMore}
                >
                    <StableLabel
                        icon={<History size={14} />}
                        options={[t("moderation.logEntries.seeOlderOnes"), t("userCard.loading")]}
                        current={loading ? 1 : 0}
                    />
                </button>
            )}
        </>
    );
}
