// src/components/Accounts/ChannelSearchInput.tsx

import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";

import { apiRequest } from "@wavyn/core/lib/api";
import { formatNumber, t } from "@wavyn/core/i18n";
import { type Channel, type ChannelResult, MIN_CHANNEL_SEARCH } from "@/shared/Profile";

/** Una búsqueda por pausa, no por tecla. */
const DEBOUNCE_MS = 250;

const FOLLOWERS: Intl.NumberFormatOptions = { notation: "compact", maximumFractionDigits: 1 };

interface Props {
    value: string;
    placeholder: string;
    disabled: boolean;
    /** Los que ya están en la lista: salen, pero no se pueden elegir. */
    added: Channel[];
    onChange: (value: string) => void;
    onPick: (channel: ChannelResult) => void;
}

/**
 * Campo para escribir un canal de Kick, con los que se encuentran debajo, como en el Multiview. Se usa con el ratón o con
 * las flechas, Intro (sin ninguno marcado, añade lo escrito) y Esc.
 */
export default function ChannelSearchInput({ value, placeholder, disabled, added, onChange, onPick }: Readonly<Props>) {
    const { results, message } = useChannelSearch(value);

    const [dismissed, setDismissed] = useState(false);
    const [active, setActive] = useState(-1);

    const listId = useId();
    const listRef = useRef<HTMLUListElement>(null);

    const channels = dismissed || disabled ? [] : results;
    const isAdded = ({ id }: Channel) => added.some(channel => channel.id === id);

    useEffect(() => setActive(-1), [results]);

    useEffect(() => {
        if (active < 0) return;

        // Solo se desplaza la lista, no la página.
        const list = listRef.current;
        const option = list?.children[active] as HTMLElement | undefined;
        if (!list || !option) return;

        const top = option.offsetTop - list.offsetTop;
        if (top < list.scrollTop) list.scrollTop = top;
        else if (top + option.offsetHeight > list.scrollTop + list.clientHeight)
            list.scrollTop = top + option.offsetHeight - list.clientHeight;
    }, [active]);

    function pick(channel: ChannelResult) {
        if (isAdded(channel)) return;

        setDismissed(true);
        onPick(channel);
    }

    function handleKeyDown(event: KeyboardEvent) {
        if (channels.length === 0) return;

        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();

            // -1 es el propio campo: desde él se entra por cualquiera de los dos extremos.
            const positions = channels.length + 1;
            const step = event.key === "ArrowDown" ? 1 : -1;
            setActive(((active + 1 + step + positions) % positions) - 1);
        } else if (event.key === "Enter" && channels[active]) {
            event.preventDefault();
            pick(channels[active]);
        } else if (event.key === "Escape") {
            event.stopPropagation();
            setDismissed(true);
        }
    }

    return (
        <>
            <input
                className="panel-input"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={channels.length > 0}
                aria-controls={listId}
                aria-activedescendant={channels[active] ? `${listId}-${active}` : undefined}
                aria-label={placeholder}
                autoComplete="off"
                spellCheck={false}
                value={value}
                maxLength={300}
                placeholder={placeholder}
                disabled={disabled}
                onKeyDown={handleKeyDown}
                onChange={event => {
                    setDismissed(false);
                    onChange(event.target.value);
                }}
            />

            {channels.length > 0 ? (
                <ul
                    ref={listRef}
                    id={listId}
                    role="listbox"
                    aria-label={t("moderation.channelSearchInput.channelsFound")}
                    className="channel-search"
                >
                    {channels.map((channel, index) => (
                        <Suggestion
                            key={channel.id}
                            id={`${listId}-${index}`}
                            channel={channel}
                            added={isAdded(channel)}
                            active={index === active}
                            onHover={() => setActive(index)}
                            onPick={() => pick(channel)}
                        />
                    ))}
                </ul>
            ) : (
                message &&
                !dismissed &&
                !disabled && (
                    <p
                        role="status"
                        className="channel-search__message"
                    >
                        {message}
                    </p>
                )
            )}
        </>
    );
}

interface SuggestionProps {
    id: string;
    channel: ChannelResult;
    added: boolean;
    active: boolean;
    onHover: () => void;
    onPick: () => void;
}

function Suggestion({ id, channel, added, active, onHover, onPick }: Readonly<SuggestionProps>) {
    const { login, name, avatarUrl, followers, live } = channel;

    const details = [
        login === name.toLowerCase() ? "" : login,
        followers === undefined
            ? ""
            : t("moderation.channelSearchInput.followers", { count: followers, total: formatNumber(followers, FOLLOWERS) })
    ];

    let status = live === undefined ? "" : live ? t("moderation.channelSearchInput.live") : "Offline";
    if (added) status = t("moderation.channelSearchInput.added");

    return (
        <li
            id={id}
            role="option"
            aria-selected={active}
            aria-disabled={added}
            className="channel-search__option"
            onMouseEnter={onHover}
            // El campo no pierde el foco.
            onMouseDown={event => event.preventDefault()}
            onClick={onPick}
        >
            {avatarUrl ? (
                <img
                    src={avatarUrl}
                    alt=""
                    loading="lazy"
                    referrerPolicy="no-referrer"
                />
            ) : (
                <span className="channel-search__initial">{name.charAt(0).toUpperCase()}</span>
            )}

            <span className="channel-search__text">
                <strong>{name}</strong>
                <small>{details.filter(Boolean).join(" · ")}</small>
            </span>

            {status && (
                <span className={`channel-search__status ${live && !added ? "channel-search__status--live" : ""}`}>{status}</span>
            )}
        </li>
    );
}

interface Search {
    results: ChannelResult[];
    /** Qué decir si no hay ninguno. */
    message: string;
}

const EMPTY: Search = { results: [], message: "" };

function useChannelSearch(value: string): Search {
    const [search, setSearch] = useState<Search>(EMPTY);

    const query = value.trim().replace(/^@/, "").toLowerCase();
    // Una dirección o varias palabras no se buscan.
    const searchable = query.length >= MIN_CHANNEL_SEARCH && /^[\w-]{1,25}$/.test(query);

    useEffect(() => {
        if (!searchable) {
            setSearch(EMPTY);
            return;
        }

        let closed = false;

        // Los anteriores se quedan hasta que llegan los nuevos.
        setSearch(({ results }) => ({ results, message: t("moderation.channelSearchInput.searchingForChannels") }));

        const timer = setTimeout(() => {
            apiRequest<ChannelResult[]>(`/api/kick/search?q=${encodeURIComponent(query)}`).then(
                results =>
                    !closed && setSearch({ results, message: t("moderation.channelSearchInput.thereIsNoKickChannelWith") }),
                error => {
                    console.warn("[Kick] No se pudieron buscar canales:", error);
                    if (!closed) {
                        setSearch({
                            results: [],
                            message: t("moderation.channelSearchInput.couldntSearchOnKickTypeThe")
                        });
                    }
                }
            );
        }, DEBOUNCE_MS);

        return () => {
            closed = true;
            clearTimeout(timer);
        };
    }, [query, searchable]);

    return search;
}
