// src/components/MultiChat/StreamInfoSection.tsx

import { ExternalLink, Search, X } from "lucide-react";
import { type CSSProperties, useCallback, useEffect, useState } from "react";
import { type SimpleIcon, siKick, siTwitch, siYoutube } from "simple-icons";

import SimpleIconComponent from "@/components/Icons/SimpleIconComponent";
import { useToast } from "@/components/Toast/ToastContext";
import { apiRequest } from "@/lib/api";
import { PLATFORM_LABELS, Platform } from "@/shared/Platform";
import type { Channels } from "@/shared/Profile";
import type { StreamCategory, StreamInfo } from "@/shared/StreamInfo";

type EditablePlatform = Platform.Twitch | Platform.Kick | Platform.YouTube;

const PLATFORMS: EditablePlatform[] = [Platform.Twitch, Platform.Kick, Platform.YouTube];

const ICONS: Record<EditablePlatform, SimpleIcon> = {
    [Platform.Twitch]: siTwitch,
    [Platform.Kick]: siKick,
    [Platform.YouTube]: siYoutube
};

const SEARCH_DELAY = 300;

/** Lo que se sabe de cada plataforma: su información o por qué no se ha podido leer. */
type Loaded = { info: StreamInfo } | { error: string };

function OpenPage({ platform, link }: Readonly<{ platform: EditablePlatform; link: string }>) {
    return (
        <button
            type="button"
            className="panel-button"
            onClick={() => window.open(link, "_blank", "noopener")}
        >
            Abrir {platform === Platform.YouTube ? "YouTube Studio" : PLATFORM_LABELS[platform]}
            <ExternalLink size={13} />
        </button>
    );
}

const MAX_TAGS = 10;

/**
 * Las etiquetas de Twitch o Kick: las nuevas quedan pendientes hasta guardar. En Twitch solo letras y números.
 */
export function TagsEditor({
    platform,
    current,
    pending,
    disabled,
    onChange
}: Readonly<{
    platform: EditablePlatform;
    current: string[] | null | undefined;
    pending: string[] | undefined;
    disabled: boolean;
    onChange: (tags: string[] | undefined) => void;
}>) {
    const [input, setInput] = useState("");
    const tags = pending ?? current ?? [];
    const twitch = platform === Platform.Twitch;

    function add() {
        const tag = input.trim().replace(/^#/, "");
        const clean = twitch ? tag.replace(/[^\p{L}\p{N}]/gu, "") : tag;

        if (!clean || tags.some(item => item.toLowerCase() === clean.toLowerCase()) || tags.length >= MAX_TAGS) return;

        onChange([...tags, clean.slice(0, 25)]);
        setInput("");
    }

    return (
        <div className="stream-info__category">
            <span className="stream-info__label">
                Etiquetas {pending ? "(sin guardar)" : current === null ? "(Kick no dice las que tiene)" : ""}
                {pending && (
                    <button
                        type="button"
                        className="stream-info__undo"
                        title="Dejar las etiquetas que tiene"
                        onClick={() => onChange(undefined)}
                    >
                        <X size={12} />
                    </button>
                )}
            </span>

            {tags.length > 0 && (
                <ul className="stream-info__tags">
                    {tags.map(tag => (
                        <li key={tag}>
                            {tag}
                            <button
                                type="button"
                                title="Quitar la etiqueta"
                                aria-label={`Quitar ${tag}`}
                                disabled={disabled}
                                onClick={() => onChange(tags.filter(item => item !== tag))}
                            >
                                <X size={11} />
                            </button>
                        </li>
                    ))}
                </ul>
            )}

            {tags.length < MAX_TAGS && (
                <input
                    className="panel-input panel-text"
                    type="text"
                    value={input}
                    maxLength={25}
                    disabled={disabled}
                    placeholder={twitch ? "Añadir etiqueta (letras y números) y Enter" : "Añadir etiqueta y Enter"}
                    aria-label={`Añadir una etiqueta de ${PLATFORM_LABELS[platform]}`}
                    onChange={event => setInput(event.target.value)}
                    onKeyDown={event => {
                        if (event.key === "Enter" || event.key === ",") {
                            event.preventDefault();
                            add();
                        }
                    }}
                    onBlur={add}
                />
            )}
        </div>
    );
}

/** El buscador de las categorías de Twitch o Kick: la elegida queda pendiente hasta guardar. */
function CategoryPicker({
    platform,
    current,
    selected,
    disabled,
    onSelect
}: Readonly<{
    platform: EditablePlatform;
    current: StreamCategory | null;
    selected: StreamCategory | null;
    disabled: boolean;
    onSelect: (category: StreamCategory | null) => void;
}>) {
    const [query, setQuery] = useState("");
    const [results, setResults] = useState<StreamCategory[]>([]);

    useEffect(() => {
        const text = query.trim();
        if (!text) {
            setResults([]);
            return;
        }

        let active = true;
        const timeout = window.setTimeout(() => {
            apiRequest<{ categories: StreamCategory[] }>(
                `/api/stream-info/categories?platform=${platform}&q=${encodeURIComponent(text)}`
            ).then(
                ({ categories }) => {
                    if (active) setResults(categories);
                },
                () => {
                    if (active) setResults([]);
                }
            );
        }, SEARCH_DELAY);

        return () => {
            active = false;
            window.clearTimeout(timeout);
        };
    }, [platform, query]);

    return (
        <div className="stream-info__category">
            <span className="stream-info__label">
                Categoría: <strong>{selected?.name ?? current?.name ?? "Sin categoría"}</strong>
                {selected && (
                    <button
                        type="button"
                        className="stream-info__undo"
                        title="Dejar la categoría que tiene"
                        onClick={() => onSelect(null)}
                    >
                        <X size={12} />
                    </button>
                )}
            </span>

            <div className="stream-info__search">
                <Search size={14} />

                <input
                    className="panel-input panel-text"
                    type="search"
                    value={query}
                    disabled={disabled}
                    placeholder={`Buscar una categoría de ${PLATFORM_LABELS[platform]}...`}
                    aria-label={`Buscar una categoría de ${PLATFORM_LABELS[platform]}`}
                    onChange={event => setQuery(event.target.value)}
                />
            </div>

            {results.length > 0 && (
                <ul className="stream-info__results">
                    {results.map(category => (
                        <li key={category.id}>
                            <button
                                type="button"
                                onClick={() => {
                                    onSelect(category);
                                    setQuery("");
                                }}
                            >
                                {category.imageUrl && (
                                    <img
                                        src={category.imageUrl}
                                        alt=""
                                    />
                                )}
                                {category.name}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

/**
 * El título y la categoría del directo de los canales del chat: el título se cambia a la vez en los marcados. Twitch y
 * Kick solo dejan cambiarlos desde otra aplicación en el canal propio; en los que se moderan, se abre su página.
 */
export default function StreamInfoSection({ channels }: Readonly<{ channels: Channels }>) {
    const toast = useToast();

    const platforms = PLATFORMS.filter(platform => channels[platform]);
    const channelKey = platforms.map(platform => `${platform}:${channels[platform]?.id}`).join(",");

    const [loaded, setLoaded] = useState<Partial<Record<EditablePlatform, Loaded>>>({});
    const [title, setTitle] = useState("");
    const [targets, setTargets] = useState<EditablePlatform[]>([]);
    const [categories, setCategories] = useState<Partial<Record<EditablePlatform, StreamCategory>>>({});
    const [tags, setTags] = useState<Partial<Record<EditablePlatform, string[]>>>({});
    const [saving, setSaving] = useState(false);

    const load = useCallback(async () => {
        const entries = await Promise.all(
            channelKey
                .split(",")
                .filter(Boolean)
                .map(async (item): Promise<[EditablePlatform, Loaded]> => {
                    const platform = item.split(":")[0] as EditablePlatform;
                    const channel = channels[platform];

                    try {
                        const query = new URLSearchParams({
                            platform,
                            channelId: channel?.id ?? "",
                            login: channel?.login ?? ""
                        });

                        return [platform, { info: await apiRequest<StreamInfo>(`/api/stream-info?${query}`) }];
                    } catch (error) {
                        return [
                            platform,
                            { error: error instanceof Error ? error.message : "No se ha podido leer la información del directo." }
                        ];
                    }
                })
        );
        const result = Object.fromEntries(entries) as Partial<Record<EditablePlatform, Loaded>>;
        const editable = entries.flatMap(([platform, value]) => ("info" in value && value.info.editable ? [platform] : []));

        setLoaded(result);
        setTargets(editable);
        setTitle(
            editable
                .map(platform => {
                    const value = result[platform];
                    return value && "info" in value ? value.info.title : "";
                })
                .find(Boolean) ?? ""
        );
        // `channels` cambia de objeto en cada render: basta con saber qué canales hay.
    }, [channelKey]);

    useEffect(() => {
        void load();
    }, [load]);

    const infoOf = (platform: EditablePlatform) => {
        const value = loaded[platform];
        return value && "info" in value ? value.info : null;
    };

    const limit = Math.min(...targets.map(platform => infoOf(platform)?.maxTitle ?? Infinity));
    const tooLong = Number.isFinite(limit) && title.trim().length > limit;
    const changesTitle = title.trim() !== "" && targets.length > 0;
    const changesCategory = Object.keys(categories).length > 0 || Object.keys(tags).length > 0;

    async function save() {
        setSaving(true);

        const changed = PLATFORMS.filter(
            platform =>
                (changesTitle && targets.includes(platform)) || categories[platform] !== undefined || tags[platform] !== undefined
        );

        const results = await Promise.all(
            changed.map(async platform => {
                try {
                    await apiRequest("/api/stream-info", {
                        method: "PUT",
                        body: {
                            platform,
                            channelId: channels[platform]?.id,
                            title: changesTitle && targets.includes(platform) ? title.trim() : undefined,
                            categoryId: categories[platform]?.id,
                            tags: tags[platform]
                        },
                        fallbackError: "No se pudo actualizar el directo."
                    });

                    return { platform, error: null };
                } catch (error) {
                    return { platform, error: error instanceof Error ? error.message : "No se pudo actualizar el directo." };
                }
            })
        );

        const done = results.filter(({ error }) => error === null).map(({ platform }) => PLATFORM_LABELS[platform]);

        if (done.length > 0) toast.success({ title: "Directo actualizado", message: done.join(", ") });

        for (const { platform, error } of results) {
            if (error !== null) toast.error({ title: `No se pudo cambiar en ${PLATFORM_LABELS[platform]}`, message: error });
        }

        setCategories({});
        setTags({});
        setSaving(false);
        await load();
    }

    if (platforms.length === 0) {
        return <p className="stream-info__notice">Vincula Twitch, Kick o YouTube para cambiar el título del directo.</p>;
    }

    if (platforms.some(platform => !loaded[platform])) {
        return <p className="stream-info__notice">Cargando la información del directo...</p>;
    }

    // Una columna por plataforma y otra, la de todas, con el título común y el botón de guardar
    const all = (
        <section className="stream-info__platform stream-info__all">
            <h3>
                {platforms.map(platform => (
                    <SimpleIconComponent
                        key={platform}
                        icon={ICONS[platform]}
                        color={`#${ICONS[platform].hex}`}
                        size={14}
                    />
                ))}
                Todas
            </h3>

            <p className="stream-info__hint">
                El título se cambia a la vez en las plataformas con «Cambiar el título aquí» activado.
            </p>

            <div className="stream-info__title">
                <input
                    className="panel-input panel-text"
                    type="text"
                    value={title}
                    disabled={saving || targets.length === 0}
                    placeholder="Título del directo"
                    aria-label="Título del directo"
                    onChange={event => setTitle(event.target.value)}
                />

                {Number.isFinite(limit) && (
                    <small className={tooLong ? "stream-info__count stream-info__count--over" : "stream-info__count"}>
                        {title.trim().length}/{limit}
                    </small>
                )}
            </div>

            <button
                type="button"
                className="panel-button stream-info__save"
                disabled={saving || tooLong || (!changesTitle && !changesCategory)}
                onClick={() => void save()}
            >
                {saving ? "Guardando..." : "Guardar cambios"}
            </button>
        </section>
    );

    return (
        <div className="stream-info__wrap">
            <div
                className="stream-info__layout"
                style={{ "--platform-count": platforms.length } as CSSProperties}
            >
                {platforms.map(platform => {
                    const value = loaded[platform];
                    const info = infoOf(platform);
                    const icon = ICONS[platform];
                    const channel = channels[platform];

                    return (
                        <section
                            key={platform}
                            className="stream-info__platform"
                            style={{ "--platform-color": `#${icon.hex}` } as CSSProperties}
                        >
                            <h3>
                                <SimpleIconComponent
                                    icon={icon}
                                    color="currentColor"
                                    size={14}
                                />
                                {PLATFORM_LABELS[platform]}
                                {channel && <small>{channel.name}</small>}
                            </h3>

                            {info?.title && <p className="stream-info__current">{info.title}</p>}
                            {info && !info.title && info.category && <p className="stream-info__current">{info.category.name}</p>}

                            {!info ? (
                                <p className="stream-info__notice">{value && "error" in value ? value.error : ""}</p>
                            ) : info.editable ? (
                                <>
                                    <label className={`panel-switch ${saving ? "panel-switch--disabled" : ""}`}>
                                        <input
                                            type="checkbox"
                                            role="switch"
                                            checked={targets.includes(platform)}
                                            disabled={saving}
                                            onChange={({ target }) =>
                                                setTargets(current =>
                                                    target.checked
                                                        ? [...current, platform]
                                                        : current.filter(item => item !== platform)
                                                )
                                            }
                                        />
                                        <span className="panel-switch__track" />
                                        <span className="panel-switch__label">Cambiar el título aquí</span>
                                    </label>

                                    {platform === Platform.YouTube ? (
                                        <div className="stream-info__category">
                                            <span className="stream-info__label">La categoría se cambia en YouTube Studio.</span>
                                            <OpenPage
                                                platform={platform}
                                                link={info.link}
                                            />
                                        </div>
                                    ) : (
                                        <>
                                            <TagsEditor
                                                platform={platform}
                                                current={info.tags}
                                                pending={tags[platform]}
                                                disabled={saving}
                                                onChange={value =>
                                                    setTags(current => {
                                                        const next = { ...current };
                                                        if (value) next[platform] = value;
                                                        else delete next[platform];
                                                        return next;
                                                    })
                                                }
                                            />

                                            <CategoryPicker
                                                platform={platform}
                                                current={info.category}
                                                selected={categories[platform] ?? null}
                                                disabled={saving}
                                                onSelect={category =>
                                                    setCategories(current => {
                                                        const next = { ...current };
                                                        if (category) next[platform] = category;
                                                        else delete next[platform];
                                                        return next;
                                                    })
                                                }
                                            />
                                        </>
                                    )}
                                </>
                            ) : (
                                <>
                                    <p className="stream-info__notice">
                                        {platform === Platform.YouTube
                                            ? "No hay ningún directo de YouTube en emisión ni programado."
                                            : platform === Platform.Twitch
                                              ? "Twitch solo deja cambiar el título y la categoría al dueño del canal desde otras aplicaciones. Sus editores pueden hacerlo en su gestor del directo."
                                              : "Kick solo deja cambiar el título y la categoría del canal propio desde otras aplicaciones. Sus moderadores pueden hacerlo desde el canal."}
                                    </p>
                                    <OpenPage
                                        platform={platform}
                                        link={info.link}
                                    />
                                </>
                            )}
                        </section>
                    );
                })}

                {all}
            </div>
        </div>
    );
}
