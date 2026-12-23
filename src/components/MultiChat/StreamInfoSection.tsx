// src/components/MultiChat/StreamInfoSection.tsx

import { ExternalLink, X } from "lucide-react";
import { type CSSProperties, type KeyboardEvent, useCallback, useEffect, useState } from "react";
import { type SimpleIcon, siKick, siTwitch, siYoutube } from "simple-icons";

import SimpleIconComponent from "@wavyn/core/components/Icons/SimpleIconComponent";
import { useToast } from "@wavyn/core/toast/ToastContext";
import { apiRequest } from "@wavyn/core/lib/api";
import { PLATFORM_LABELS, Platform } from "@wavyn/core/shared/Platform";
import type { Channels } from "@/shared/Profile";
import type { StreamCategory, StreamInfo } from "@/shared/StreamInfo";

type EditablePlatform = Platform.Twitch | Platform.Kick | Platform.YouTube;

const PLATFORMS: EditablePlatform[] = [Platform.Twitch, Platform.Kick, Platform.YouTube];

/** Las que tienen categorías en su API (YouTube, solo el título). */
const WITH_CATEGORIES: EditablePlatform[] = [Platform.Twitch, Platform.Kick];

const ICONS: Record<EditablePlatform, SimpleIcon> = {
    [Platform.Twitch]: siTwitch,
    [Platform.Kick]: siKick,
    [Platform.YouTube]: siYoutube
};

const SEARCH_DELAY = 300;
const MAX_RESULTS = 8;

/** Lo que se sabe de cada plataforma: su información o por qué no se ha podido leer. */
type Loaded = { info: StreamInfo } | { error: string };

/** Una categoría encontrada, con su versión de cada plataforma (mismo nombre). */
interface FoundCategory {
    name: string;
    byPlatform: Partial<Record<EditablePlatform, StreamCategory>>;
}

const color = (platform: EditablePlatform) => `#${ICONS[platform].hex}`;

/** Por qué no se puede cambiar desde aquí en esa plataforma, o null si se puede. */
function blockedReason(platform: EditablePlatform, value: Loaded | undefined): string | null {
    if (!value) return "Cargando...";
    if ("error" in value) return value.error;
    if (value.info.editable) return null;
    if (platform === Platform.YouTube) return "No hay ningún directo de YouTube en emisión ni programado.";

    return platform === Platform.Twitch
        ? "Twitch solo deja cambiarlo al dueño del canal desde otras aplicaciones: sus editores, en su gestor del directo."
        : "Kick solo deja cambiarlo en el canal propio desde otras aplicaciones: sus moderadores, desde el canal.";
}

/** La portada de una categoría, con el borde del color de su plataforma. */
function Cover({ platform, category }: Readonly<{ platform: EditablePlatform; category?: StreamCategory }>) {
    if (!category?.imageUrl) return null;

    return (
        <span
            className="stream-info__cover"
            style={{ "--platform-color": color(platform) } as CSSProperties}
            title={PLATFORM_LABELS[platform]}
        >
            <img
                src={category.imageUrl}
                alt=""
            />
        </span>
    );
}

/** Los interruptores de las plataformas a la izquierda del campo: en cuáles se cambia. */
function PlatformToggles({
    platforms,
    active,
    blocked,
    disabled,
    onToggle
}: Readonly<{
    platforms: EditablePlatform[];
    active: EditablePlatform[];
    blocked: (platform: EditablePlatform) => string | null;
    disabled: boolean;
    onToggle: (platform: EditablePlatform) => void;
}>) {
    return (
        <div className="stream-info__toggles">
            {platforms.map(platform => {
                const reason = blocked(platform);
                const on = active.includes(platform) && reason === null;

                return (
                    <button
                        key={platform}
                        type="button"
                        className={`stream-info__toggle${on ? " stream-info__toggle--active" : ""}`}
                        style={{ "--platform-color": color(platform) } as CSSProperties}
                        aria-pressed={on}
                        aria-label={PLATFORM_LABELS[platform]}
                        title={reason ?? `${on ? "No cambiarlo" : "Cambiarlo"} en ${PLATFORM_LABELS[platform]}`}
                        disabled={disabled || reason !== null}
                        onClick={() => onToggle(platform)}
                    >
                        <SimpleIconComponent
                            icon={ICONS[platform]}
                            color={on ? color(platform) : "currentColor"}
                            size={14}
                        />
                    </button>
                );
            })}
        </div>
    );
}

/**
 * El título y la categoría del directo de los canales del chat, como los comandos: un campo para el título y otro para
 * la categoría (con autocompletado), y a su izquierda las plataformas en las que se cambian. Twitch y Kick solo dejan
 * cambiarlos desde otra aplicación en el canal propio; en los que se moderan, se abre su página.
 */
export default function StreamInfoSection({ channels }: Readonly<{ channels: Channels }>) {
    const toast = useToast();

    const platforms = PLATFORMS.filter(platform => channels[platform]);
    const channelKey = platforms.map(platform => `${platform}:${channels[platform]?.id}`).join(",");

    const [loaded, setLoaded] = useState<Partial<Record<EditablePlatform, Loaded>>>({});
    const [saving, setSaving] = useState(false);

    const [title, setTitle] = useState("");
    const [titleTargets, setTitleTargets] = useState<EditablePlatform[]>([]);

    const [categoryTargets, setCategoryTargets] = useState<EditablePlatform[]>([]);
    const [query, setQuery] = useState("");
    const [found, setFound] = useState<FoundCategory[]>([]);
    const [chosen, setChosen] = useState<FoundCategory | null>(null);
    const [highlighted, setHighlighted] = useState(0);
    const [listOpen, setListOpen] = useState(false);

    const load = useCallback(async () => {
        const entries = await Promise.all(
            channelKey
                .split(",")
                .filter(Boolean)
                .map(async (item): Promise<[EditablePlatform, Loaded]> => {
                    const platform = item.split(":")[0] as EditablePlatform;
                    const channel = channels[platform];

                    try {
                        const params = new URLSearchParams({
                            platform,
                            channelId: channel?.id ?? "",
                            login: channel?.login ?? ""
                        });

                        return [platform, { info: await apiRequest<StreamInfo>(`/api/stream-info?${params}`) }];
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
        setTitleTargets(editable);
        setCategoryTargets(editable.filter(platform => WITH_CATEGORIES.includes(platform)));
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
    const blocked = (platform: EditablePlatform) => blockedReason(platform, loaded[platform]);

    // Solo se muestran los campos de las plataformas donde se puede cambiar (en un canal que se modera, ninguno)
    const editablePlatforms = platforms.filter(platform => blocked(platform) === null);
    const categoryPlatforms = editablePlatforms.filter(platform => WITH_CATEGORIES.includes(platform));
    const activeTitle = titleTargets.filter(platform => blocked(platform) === null);
    const activeCategory = categoryTargets.filter(platform => blocked(platform) === null);
    const searchKey = activeCategory.join(",");

    // Las categorías de las plataformas marcadas, juntas las del mismo nombre
    useEffect(() => {
        const text = query.trim();
        if (!text || chosen) {
            setFound([]);
            return;
        }

        let active = true;
        const timeout = window.setTimeout(() => {
            const searched = searchKey.split(",").filter(Boolean) as EditablePlatform[];

            void Promise.all(
                searched.map(platform =>
                    apiRequest<{ categories: StreamCategory[] }>(
                        `/api/stream-info/categories?platform=${platform}&q=${encodeURIComponent(text)}`
                    ).then(
                        ({ categories }) => [platform, categories] as const,
                        () => [platform, [] as StreamCategory[]] as const
                    )
                )
            ).then(results => {
                if (!active) return;

                const byName = new Map<string, FoundCategory>();
                for (const [platform, categories] of results) {
                    for (const category of categories) {
                        const key = category.name.toLowerCase();
                        const entry = byName.get(key) ?? { name: category.name, byPlatform: {} };
                        entry.byPlatform[platform] = category;
                        byName.set(key, entry);
                    }
                }

                setFound([...byName.values()].slice(0, MAX_RESULTS));
                setHighlighted(0);
            });
        }, SEARCH_DELAY);

        return () => {
            active = false;
            window.clearTimeout(timeout);
        };
    }, [query, chosen, searchKey]);

    const limit = Math.min(...activeTitle.map(platform => infoOf(platform)?.maxTitle ?? Infinity));
    const tooLong = Number.isFinite(limit) && title.trim().length > limit;
    const titleChanges = activeTitle.filter(platform => title.trim() !== "" && title.trim() !== infoOf(platform)?.title);
    const categoryChanges = chosen ? activeCategory.filter(platform => chosen.byPlatform[platform]) : [];
    const missing = chosen ? activeCategory.filter(platform => !chosen.byPlatform[platform]) : [];

    function toggle(setter: typeof setTitleTargets, platform: EditablePlatform) {
        setter(current => (current.includes(platform) ? current.filter(item => item !== platform) : [...current, platform]));
    }

    function choose(category: FoundCategory) {
        setChosen(category);
        setQuery(category.name);
        setListOpen(false);
    }

    function handleCategoryKeys(event: KeyboardEvent<HTMLInputElement>) {
        if (!listOpen || found.length === 0) return;

        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const step = event.key === "ArrowDown" ? 1 : -1;
            setHighlighted(index => (index + step + found.length) % found.length);
        } else if (event.key === "Enter" || event.key === "Tab") {
            event.preventDefault();
            choose(found[Math.min(highlighted, found.length - 1)]);
        } else if (event.key === "Escape") {
            setListOpen(false);
        }
    }

    async function save() {
        setSaving(true);

        const changed = PLATFORMS.filter(platform => titleChanges.includes(platform) || categoryChanges.includes(platform));

        const results = await Promise.all(
            changed.map(async platform => {
                try {
                    await apiRequest("/api/stream-info", {
                        method: "PUT",
                        body: {
                            platform,
                            channelId: channels[platform]?.id,
                            title: titleChanges.includes(platform) ? title.trim() : undefined,
                            categoryId: categoryChanges.includes(platform) ? chosen?.byPlatform[platform]?.id : undefined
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

        setChosen(null);
        setQuery("");
        setSaving(false);
        await load();
    }

    if (platforms.length === 0) {
        return <p className="stream-info__notice">Vincula Twitch, Kick o YouTube para cambiar el título del directo.</p>;
    }

    if (platforms.some(platform => !loaded[platform])) {
        return <p className="stream-info__notice">Cargando la información del directo...</p>;
    }

    const blockedPlatforms = platforms.filter(platform => blocked(platform) !== null);

    return (
        <div className="stream-info">
            {editablePlatforms.length > 0 && (
                <div className="stream-info__row">
                    <span className="stream-info__row-label">Título</span>

                    <div className="stream-info__field">
                        <PlatformToggles
                            platforms={editablePlatforms}
                            active={titleTargets}
                            blocked={blocked}
                            disabled={saving}
                            onToggle={platform => toggle(setTitleTargets, platform)}
                        />

                        <input
                            type="text"
                            value={title}
                            disabled={saving || activeTitle.length === 0}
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
                </div>
            )}

            {categoryPlatforms.length > 0 && (
                <div className="stream-info__row">
                    <span className="stream-info__row-label">Categoría</span>

                    <div className="stream-info__field">
                        <PlatformToggles
                            platforms={categoryPlatforms}
                            active={categoryTargets}
                            blocked={blocked}
                            disabled={saving}
                            onToggle={platform => toggle(setCategoryTargets, platform)}
                        />

                        {chosen &&
                            WITH_CATEGORIES.map(platform => (
                                <Cover
                                    key={platform}
                                    platform={platform}
                                    category={chosen.byPlatform[platform]}
                                />
                            ))}

                        <input
                            type="text"
                            value={query}
                            disabled={saving || activeCategory.length === 0}
                            placeholder="Buscar una categoría..."
                            aria-label="Categoría del directo"
                            role="combobox"
                            aria-expanded={listOpen && found.length > 0}
                            onChange={event => {
                                setQuery(event.target.value);
                                setChosen(null);
                                setListOpen(true);
                            }}
                            onFocus={() => setListOpen(true)}
                            onBlur={() => setListOpen(false)}
                            onKeyDown={handleCategoryKeys}
                        />

                        {chosen && (
                            <button
                                type="button"
                                className="stream-info__undo"
                                title="Dejar la categoría que tiene"
                                aria-label="Dejar la categoría que tiene"
                                onClick={() => {
                                    setChosen(null);
                                    setQuery("");
                                }}
                            >
                                <X size={13} />
                            </button>
                        )}

                        {listOpen && found.length > 0 && (
                            <ul
                                className="stream-info__suggestions"
                                role="listbox"
                            >
                                {found.map((category, index) => (
                                    <li
                                        key={category.name}
                                        role="option"
                                        aria-selected={index === highlighted}
                                    >
                                        <button
                                            type="button"
                                            className={index === highlighted ? "stream-info__suggestion--active" : undefined}
                                            onMouseDown={event => event.preventDefault()}
                                            onMouseEnter={() => setHighlighted(index)}
                                            onClick={() => choose(category)}
                                        >
                                            {WITH_CATEGORIES.map(platform => (
                                                <Cover
                                                    key={platform}
                                                    platform={platform}
                                                    category={category.byPlatform[platform]}
                                                />
                                            ))}
                                            {category.name}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                </div>
            )}

            {chosen && missing.length > 0 && (
                <p className="stream-info__notice">
                    «{chosen.name}» no está en {missing.map(platform => PLATFORM_LABELS[platform]).join(" ni ")}: allí no se
                    cambia la categoría.
                </p>
            )}

            <ul className="stream-info__now">
                {platforms.map(platform => {
                    const info = infoOf(platform);
                    if (!info) return null;

                    return (
                        <li key={platform}>
                            <SimpleIconComponent
                                icon={ICONS[platform]}
                                color={color(platform)}
                                size={13}
                            />
                            <span>{info.title || "Sin título"}</span>
                            {info.category && <small>{info.category.name}</small>}
                        </li>
                    );
                })}
            </ul>

            {blockedPlatforms.map(platform => {
                const info = infoOf(platform);

                return (
                    <div
                        key={platform}
                        className="stream-info__blocked"
                    >
                        <p className="stream-info__notice">{blocked(platform)}</p>
                        {info?.link && (
                            <button
                                type="button"
                                className="panel-button"
                                onClick={() => window.open(info.link, "_blank", "noopener")}
                            >
                                Abrir {platform === Platform.YouTube ? "YouTube Studio" : PLATFORM_LABELS[platform]}
                                <ExternalLink size={13} />
                            </button>
                        )}
                    </div>
                );
            })}

            {editablePlatforms.length > 0 && (
                <div className="stream-info__actions">
                    <button
                        type="button"
                        className="panel-button"
                        disabled={saving || tooLong || (titleChanges.length === 0 && categoryChanges.length === 0)}
                        onClick={() => void save()}
                    >
                        {saving ? "Guardando..." : "Guardar cambios"}
                    </button>
                </div>
            )}
        </div>
    );
}
