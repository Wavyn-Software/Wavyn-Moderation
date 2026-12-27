// src/components/Moderation/LogEntries.tsx

import ModerationLogList from "@wavyn/core/components/Moderation/ModerationLogList";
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
                <p className="moderation-empty">{loading ? "Cargando el historial…" : empty}</p>
            )}

            {more && (
                <button
                    type="button"
                    className="panel-button moderation-more"
                    disabled={loading}
                    onClick={loadMore}
                >
                    {loading ? "Cargando…" : "Ver más antiguas"}
                </button>
            )}
        </>
    );
}
