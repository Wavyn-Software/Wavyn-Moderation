// src/components/Moderation/ModuleGrid.tsx

import { GripVertical, type LucideIcon, X } from "lucide-react";
import { type CSSProperties, type PointerEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";

import { t } from "@wavyn/core/i18n";
import { createGrid, type Drop, type Rect, type Size } from "@/components/Moderation/gridGeometry";
import {
    isRemovable,
    isStack,
    type LayoutNode,
    MODULE_IDS,
    type ModuleId,
    removeModule,
    showModule
} from "@/components/Moderation/moduleLayout";
import ResizeHandle from "@/components/Moderation/ResizeHandle";

export interface Module {
    title: string;
    icon: LucideIcon;
    /** A la derecha de la cabecera. */
    actions?: ReactNode;
    content: ReactNode;
}

interface Drag {
    id: ModuleId;
    left: number;
    top: number;
    /** Por dónde se ha cogido el módulo, desde su esquina. */
    grab: { x: number; y: number };
    /** Dónde se pulsó: soltado ahí, no cambia nada. */
    origin: { x: number; y: number };
    /** Lo que pasa al soltarlo ahí; null si se queda donde estaba. */
    drop: Drop | null;
}

interface Props {
    /** Los que puede tener el canal. */
    modules: Partial<Record<ModuleId, Module>>;
    layout: LayoutNode;
    /** Con el candado abierto: los módulos se mueven, cambian de tamaño y se quitan. */
    editing: boolean;
    onChange: (layout: LayoutNode) => void;
}

/** Lo que se mueve el puntero, o lo que se deja pulsado, antes de que empiece a arrastrar. */
const DRAG_DISTANCE = 6;
const HOLD_MS = 300;

/** El ancho del vídeo en el módulo del directo: 16:9, lo más grande que quepa (como .moderation-player-slot). */
const getPlayerWidth = ({ width, height }: Rect) => Math.max(1, Math.min(width - 2, ((height - 44 - 2) * 16) / 9));

const toStyle = ({ left, top, width, height }: Rect) => ({ left, top, width, height });

/**
 * Los módulos de la página, que la llenan sin pasarse. Con el candado abierto se arrastran por su título —entre dos, a un
 * borde de la página o a un lado de otro, donde hacen una fila o una columna nueva— y cambian de tamaño por el hueco que
 * los separa, o las dos cosas con las flechas. Soltado en el centro de otro, comparten sitio y se cambia de uno a otro con
 * las pestañas de su cabecera, con el candado echado o no. Cambian de sitio solo con CSS: si se movieran dentro del
 * documento, el navegador volvería a cargar el vídeo; por lo mismo, los de detrás de una pestaña siguen ahí, ocultos.
 */
export default function ModuleGrid({ modules, layout, editing, onChange }: Readonly<Props>) {
    const gridRef = useRef<HTMLDivElement>(null);

    const [size, setSize] = useState<Size | null>(null);
    const [drag, setDrag] = useState<Drag | null>(null);
    /** Los tamaños mientras se arrastra: se guardan al soltar. */
    const [resizing, setResizing] = useState<LayoutNode | null>(null);

    useLayoutEffect(() => {
        const element = gridRef.current;
        if (!element) return;

        const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
        const observer = new ResizeObserver(measure);

        measure();
        observer.observe(element);

        return () => observer.disconnect();
    }, []);

    const grid = size && createGrid(resizing ?? layout, size);

    /**
     * Mientras se cambia el tamaño, el vídeo se queda con el que tenía y solo se escala: si cambiara de verdad con cada
     * movimiento, el reproductor de la plataforma se recolocaría entero cada vez y todo iría a saltos.
     */
    const streamFrom = resizing && size ? createGrid(layout, size).modules.stream : undefined;
    const streamTo = grid?.modules.stream;
    const frozenWidth = streamFrom && getPlayerWidth(streamFrom);
    const playerStyle =
        frozenWidth && streamTo
            ? ({
                  "--player-frozen-width": `${frozenWidth}px`,
                  "--player-scale": getPlayerWidth(streamTo) / frozenWidth
              } as CSSProperties)
            : undefined;

    /** El tamaño que toca, a lo sumo una vez por fotograma. */
    const pendingResize = useRef<LayoutNode | null>(null);
    const resizeFrame = useRef(0);

    function resizeTo(next: LayoutNode) {
        pendingResize.current = next;
        cancelAnimationFrame(resizeFrame.current);
        resizeFrame.current = requestAnimationFrame(() => setResizing(pendingResize.current));
    }

    function getPoint({ clientX, clientY }: PointerEvent) {
        const { left = 0, top = 0 } = gridRef.current?.getBoundingClientRect() ?? {};

        return { x: clientX - left, y: clientY - top };
    }

    /**
     * Lo pulsado, hasta que se mueve lo bastante o se deja pulsado un momento: entonces se arrastra. Si no, es un clic (en
     * una pestaña, abrirla).
     */
    const pressRef = useRef<{ id: ModuleId; x: number; y: number; timer: number } | null>(null);
    /** Si se acaba de arrastrar: el clic que viene detrás no es para abrir la pestaña. */
    const draggedRef = useRef(false);

    /** Lo que pasa al soltar en `point`; nada si sigue donde se pulsó. */
    function getDrop(id: ModuleId, origin: { x: number; y: number }, point: { x: number; y: number }) {
        if (!grid || Math.hypot(point.x - origin.x, point.y - origin.y) < DRAG_DISTANCE) return null;

        return grid.drop(id, point);
    }

    function clearPress() {
        if (pressRef.current) clearTimeout(pressRef.current.timer);
        pressRef.current = null;
    }

    /** Empieza a arrastrar lo pulsado, con el puntero en `point`. */
    function beginDrag(point: { x: number; y: number }) {
        const press = pressRef.current;
        const rect = press && grid?.modules[press.id];
        if (!press || !rect || !grid) return;

        clearTimeout(press.timer);

        const grab = { x: press.x - rect.left, y: press.y - rect.top };

        const origin = { x: press.x, y: press.y };

        setDrag({
            id: press.id,
            left: point.x - grab.x,
            top: point.y - grab.y,
            grab,
            origin,
            drop: getDrop(press.id, origin, point)
        });
    }

    function startDrag(event: PointerEvent<HTMLButtonElement>, id: ModuleId) {
        if (!grid?.modules[id] || event.button !== 0) return;

        event.currentTarget.setPointerCapture(event.pointerId);
        clearPress();
        draggedRef.current = false;

        const point = getPoint(event);
        const timer = window.setTimeout(() => beginDrag(point), HOLD_MS);

        pressRef.current = { id, ...point, timer };
    }

    function moveDrag(event: PointerEvent) {
        if (!grid) return;

        const point = getPoint(event);
        const press = pressRef.current;

        if (!drag) {
            if (press && Math.hypot(point.x - press.x, point.y - press.y) >= DRAG_DISTANCE) beginDrag(point);
            return;
        }

        setDrag({
            ...drag,
            left: point.x - drag.grab.x,
            top: point.y - drag.grab.y,
            drop: getDrop(drag.id, drag.origin, point)
        });
    }

    function endDrag() {
        clearPress();
        draggedRef.current = drag !== null;
        if (drag?.drop) onChange(drag.drop.layout);
        setDrag(null);
    }

    function cancelDrag() {
        clearPress();
        setDrag(null);
    }

    function endResize() {
        cancelAnimationFrame(resizeFrame.current);

        const next = pendingResize.current ?? resizing;
        pendingResize.current = null;

        if (next) onChange(next);
        setResizing(null);
    }

    const source = drag && grid?.modules[drag.id];

    return (
        <div className="moderation-modules">
            <div
                ref={gridRef}
                className={`moderation-grid ${drag ? "moderation-grid--dragging" : ""} ${resizing ? "moderation-grid--resizing" : ""}`}
            >
                {source && (
                    <div
                        key="source"
                        className="moderation-grid__source"
                        style={toStyle(source)}
                    />
                )}

                {MODULE_IDS.map(id => {
                    const rect = grid?.modules[id];
                    const module = modules[id];
                    // Hasta medir la ventana no se sabe dónde va.
                    if (!rect || !module) return null;

                    const { title, icon: Icon, actions, content } = module;
                    const dragging = drag?.id === id;
                    const node = grid?.nodes[id];
                    const tabs = node && isStack(node) ? node.tabs : null;
                    // El que se saca de detrás de una pestaña se ve mientras se arrastra.
                    const hidden = node !== undefined && node.module !== id && !dragging;

                    const tabList = tabs && (
                        <div
                            className="moderation-module__tabs"
                            role="tablist"
                            aria-label={t("moderation.moduleGrid.sectionsInThisSpot")}
                        >
                            {tabs.map(tab => {
                                const other = modules[tab];
                                if (!other) return null;

                                const TabIcon = other.icon;

                                return (
                                    <button
                                        key={tab}
                                        type="button"
                                        role="tab"
                                        aria-selected={tab === id}
                                        title={
                                            editing
                                                ? t("moderation.moduleGrid.holdItOrDragItTo", { title: other.title })
                                                : other.title
                                        }
                                        onClick={() => {
                                            if (draggedRef.current) draggedRef.current = false;
                                            else if (tab !== id) onChange(showModule(layout, tab));
                                        }}
                                        {...(editing && {
                                            onPointerDown: event => startDrag(event, tab),
                                            onPointerMove: moveDrag,
                                            onPointerUp: endDrag,
                                            onPointerCancel: cancelDrag
                                        })}
                                    >
                                        <TabIcon size={14} />
                                        <span>{other.title}</span>
                                    </button>
                                );
                            })}
                        </div>
                    );

                    return (
                        <section
                            key={id}
                            className={`moderation-module moderation-module--${id} ${dragging ? "moderation-module--dragging" : ""} ${hidden ? "moderation-module--hidden" : ""}`}
                            aria-hidden={hidden || undefined}
                            style={
                                dragging
                                    ? {
                                          ...toStyle(rect),
                                          left: drag.left,
                                          top: drag.top,
                                          // Encoge hacia el puntero, para ver dónde va a caer.
                                          transformOrigin: `${drag.grab.x}px ${drag.grab.y}px`
                                      }
                                    : { ...toStyle(rect), ...(id === "stream" && playerStyle) }
                            }
                            aria-label={title}
                        >
                            <header className="moderation-module__header">
                                {editing ? (
                                    <button
                                        type="button"
                                        className={`moderation-module__title moderation-module__handle ${tabs ? "moderation-module__handle--grip" : ""}`}
                                        aria-label={t("moderation.moduleGrid.move", { title })}
                                        title={
                                            tabs
                                                ? t("moderation.moduleGrid.dragToTakeOutOfHere", { title })
                                                : t("moderation.moduleGrid.dragToMoveOrUseThe")
                                        }
                                        onPointerDown={event => startDrag(event, id)}
                                        onPointerMove={moveDrag}
                                        onPointerUp={endDrag}
                                        onPointerCancel={cancelDrag}
                                        onKeyDown={event => {
                                            const next = drag ? null : grid?.move(id, event.key);
                                            if (!next) return;

                                            event.preventDefault();
                                            onChange(next);
                                        }}
                                    >
                                        <GripVertical size={15} />
                                        {!tabs && (
                                            <>
                                                <Icon size={15} />
                                                <span>{title}</span>
                                            </>
                                        )}
                                    </button>
                                ) : (
                                    !tabs && (
                                        <div className="moderation-module__title">
                                            <Icon size={15} />
                                            <span>{title}</span>
                                        </div>
                                    )
                                )}

                                {tabList}

                                <div className="moderation-module__actions">
                                    {actions}

                                    {editing && isRemovable(id) && (
                                        <button
                                            type="button"
                                            className="panel-button"
                                            title={t("moderation.moduleGrid.removeFromThePage")}
                                            aria-label={t("moderation.moduleGrid.remove", { title })}
                                            onClick={() => onChange(removeModule(layout, id))}
                                        >
                                            <X size={14} />
                                        </button>
                                    )}
                                </div>
                            </header>

                            <div className="moderation-module__body">{content}</div>
                        </section>
                    );
                })}

                {editing &&
                    grid?.handles.map(({ key, orientation, ids, rect, value, resize }) => (
                        <ResizeHandle
                            key={key}
                            label={`${orientation === "vertical" ? t("moderation.moduleGrid.width") : t("moderation.moduleGrid.height")} de ${ids.map(id => modules[id]?.title).join(" y ")}`}
                            orientation={orientation}
                            style={toStyle(rect)}
                            value={value}
                            onResize={next => resizeTo(resize(next))}
                            onEnd={endResize}
                            onStep={next => onChange(resize(next))}
                        />
                    ))}

                {drag?.drop && (
                    <div
                        key="target"
                        className="moderation-grid__target"
                        style={toStyle(drag.drop.highlight)}
                    />
                )}
            </div>
        </div>
    );
}
