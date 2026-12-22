// src/components/Moderation/gridGeometry.ts

import {
    type Direction,
    getModuleIds,
    insertNode,
    isSplit,
    isStack,
    isStackable,
    type LayoutNode,
    type ModuleId,
    type ModuleNode,
    normalize,
    type Side,
    type SplitNode,
    sum,
    type Target,
    updateNode
} from "@/components/Moderation/moduleLayout";

export interface Point {
    x: number;
    y: number;
}

export interface Size {
    width: number;
    height: number;
}

export interface Rect extends Size {
    left: number;
    top: number;
}

/** Un hueco que se arrastra para cambiar el tamaño de lo que tiene antes. */
interface Handle {
    key: string;
    orientation: "horizontal" | "vertical";
    /** Los módulos que cambian de tamaño. */
    ids: ModuleId[];
    rect: Rect;
    value: number;
    resize: (value: number) => LayoutNode;
}

export interface Drop {
    /** Lo que se marca mientras se arrastra. */
    highlight: Rect;
    layout: LayoutNode;
}

/** La página para un tamaño de ventana: dónde va cada cosa y cómo cambia. */
interface Grid {
    /** Los que comparten sitio, todos en el mismo. */
    modules: Partial<Record<ModuleId, Rect>>;
    /** El nodo de cada módulo: con varios, se ve el suyo `module`. */
    nodes: Partial<Record<ModuleId, ModuleNode>>;
    handles: Handle[];
    /** Soltar un módulo en un punto; null si se queda donde está. */
    drop: (id: ModuleId, point: Point) => Drop | null;
    /** Pulsar una tecla en un módulo; null si no es una flecha o no hay a dónde ir. */
    move: (id: ModuleId, key: string) => LayoutNode | null;
}

/** El hueco entre los módulos. */
const GAP = 12;

/** El grosor de la marca de una fila o una columna nueva. */
const BAND = 28;

const BORDER = 1;

/** Altura de la cabecera de un módulo: la misma que en _Moderation.scss. */
const HEADER_HEIGHT = 44;

/** Por debajo de esto solo se encoge si no cabe todo. */
const MIN_WIDTHS: Record<ModuleId, number> = {
    stream: 320,
    chat: 320,
    activity: 220,
    rewards: 220,
    history: 220,
    automod: 220,
    modes: 220,
    unban: 240,
    terms: 220,
    info: 280,
    polls: 260,
    predictions: 260
};
const MIN_HEIGHTS: Record<ModuleId, number> = {
    stream: 226,
    chat: 240,
    activity: 160,
    rewards: 160,
    history: 160,
    automod: 160,
    modes: 160,
    unban: 180,
    terms: 160,
    info: 200,
    polls: 200,
    predictions: 200
};

/** Soltado en el centro de otro, en esta parte de su ancho y su alto, comparte sitio con él. */
const STACK_REACH = 0.3;

/** A esta distancia de un hueco o de un borde, el módulo va ahí y no a un lado del que tiene debajo. */
const GAP_REACH = 8;
const EDGE_REACH = 18;
const INNER_EDGE_REACH = 40;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

/** El alto del directo con el vídeo en 16:9 a todo el ancho, y al revés. */
const streamHeight = (width: number) => HEADER_HEIGHT + ((width - 2 * BORDER) * 9) / 16 + 2 * BORDER;
const streamWidth = (height: number) => ((height - HEADER_HEIGHT - 2 * BORDER) * 16) / 9 + 2 * BORDER;

interface Placed {
    node: LayoutNode;
    rect: Rect;
    parent: SplitNode | null;
}

const getGaps = (split: SplitNode) => (split.children.length - 1) * GAP;

function getMinWidth(node: LayoutNode): number {
    if (!isSplit(node)) return Math.max(...getModuleIds(node).map(id => MIN_WIDTHS[id]));

    const widths = node.children.map(getMinWidth);

    return node.direction === "row" ? sum(widths) + getGaps(node) : Math.max(...widths);
}

/** Reparte un tamaño según los pesos y respetando los mínimos; si no caben, en proporción a ellos. */
function share(total: number, items: { weight: number; min: number }[]): number[] {
    const minimum = sum(items.map(({ min }) => min));
    if (minimum >= total) return items.map(({ min }) => (min * total) / minimum);

    const sizes = new Map<number, number>();

    for (;;) {
        const pending = items.map((item, index) => ({ ...item, index })).filter(({ index }) => !sizes.has(index));
        const unit = (total - sum([...sizes.values()])) / sum(pending.map(({ weight }) => weight));
        const small = pending.filter(({ weight, min }) => unit * weight < min);

        for (const { index, min } of small) sizes.set(index, min);

        if (small.length === 0) return items.map(({ weight }, index) => sizes.get(index) ?? unit * weight);
    }
}

/** Los anchos de una fila, en píxeles enteros. */
function getWidths(split: SplitNode, width: number): number[] {
    const widths = share(
        width - getGaps(split),
        split.children.map(child => ({ weight: child.weight, min: getMinWidth(child) }))
    );
    const ends = widths.map((_, index) => Math.round(sum(widths.slice(0, index + 1))));

    return ends.map((end, index) => end - (ends[index - 1] ?? 0));
}

/** Si el alto sale del ancho: el directo, o la fila en la que está. */
const isRigid = (node: LayoutNode): boolean =>
    isSplit(node) ? node.direction === "row" && node.children.some(isRigid) : node.module === "stream";

function getMinHeight(node: LayoutNode): number {
    if (!isSplit(node)) return Math.max(...getModuleIds(node).map(id => MIN_HEIGHTS[id]));

    const heights = node.children.map(getMinHeight);

    return node.direction === "column" ? sum(heights) + getGaps(node) : Math.max(...heights);
}

/** El alto de un nodo que lo saca del ancho. */
function getRigidHeight(node: LayoutNode, width: number): number {
    if (!isSplit(node)) return streamHeight(width);

    const widths = getWidths(node, width);

    return Math.max(
        ...node.children.map((child, index) => (isRigid(child) ? getRigidHeight(child, widths[index]) : getMinHeight(child)))
    );
}

/** Los altos de una columna: el directo, el que le toca si los demás caben, y ellos se reparten el resto. */
function getHeights(split: SplitNode, { width, height }: Size): number[] {
    const total = height - getGaps(split);
    const items = split.children.map(child => ({ weight: child.weight, min: getMinHeight(child) }));
    const rigid = split.children.findIndex(isRigid);
    const spare = total - sum(items.map(({ min }) => min));

    if (rigid < 0 || spare <= 0) return share(total, items);

    const { min } = items[rigid];
    const rigidHeight = clamp(getRigidHeight(split.children[rigid], width), min, min + spare);

    return share(
        total - rigidHeight,
        items.filter((_, index) => index !== rigid)
    ).toSpliced(rigid, 0, rigidHeight);
}

/** El sitio de cada nodo, los de fuera primero. */
function placeNode(node: LayoutNode, rect: Rect, parent: SplitNode | null = null): Placed[] {
    const placed: Placed[] = [{ node, rect, parent }];
    if (!isSplit(node)) return placed;

    const row = node.direction === "row";
    let offset = 0;

    for (const [index, size] of (row ? getWidths(node, rect.width) : getHeights(node, rect)).entries()) {
        const childRect = row
            ? { ...rect, left: rect.left + offset, width: size }
            : { ...rect, top: rect.top + offset, height: size };

        placed.push(...placeNode(node.children[index], childRect, node));
        offset += size + GAP;
    }

    return placed;
}

/** Cambia el tamaño de un hijo a costa de otro; los demás se quedan como se ven. */
function resizePair(
    tree: LayoutNode,
    split: SplitNode,
    { sizes, mins }: { sizes: number[]; mins: number[] },
    [index, other]: [number, number],
    value: number
): LayoutNode {
    const both = sizes[index] + sizes[other];
    const scale = Math.min(1, both / (mins[index] + mins[other]));
    const next = [...sizes];

    next[index] = clamp(value, mins[index] * scale, both - mins[other] * scale);
    next[other] = both - next[index];

    const resized = updateNode(tree, split, {
        ...split,
        children: split.children.map((child, position) => ({ ...child, weight: next[position] }))
    });

    return normalize(resized) ?? tree;
}

const contains = ({ left, top, width, height }: Rect, { x, y }: Point, margin = 0) =>
    x >= left - margin && x <= left + width + margin && y >= top - margin && y <= top + height + margin;

const toDirection = (side: Side): Direction => (side === "left" || side === "right" ? "row" : "column");

const isAfter = (side: Side) => side === "right" || side === "bottom";

/** El borde de un rectángulo más cercano al punto, en píxeles. */
function getEdge({ left, top, width, height }: Rect, { x, y }: Point, sides: Side[]) {
    const distances: Record<Side, number> = { left: x - left, right: left + width - x, top: y - top, bottom: top + height - y };
    const side = sides.reduce((best, other) => (distances[other] < distances[best] ? other : best));

    return { side, distance: distances[side] };
}

/** La parte de un rectángulo pegada a uno de sus bordes. */
function getSlice({ left, top, width, height }: Rect, side: Side, size: number): Rect {
    return toDirection(side) === "row"
        ? { left: side === "left" ? left : left + width - size, top, width: size, height }
        : { left, top: side === "top" ? top : top + height - size, width, height: size };
}

const ALL_SIDES: Side[] = ["left", "right", "top", "bottom"];

const ARROWS: Record<string, Side> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "top", ArrowDown: "bottom" };

/** Reparte la ventana entre los módulos. Siempre caben todos: si falta sitio, encogen. */
export function createGrid(tree: LayoutNode, size: Size): Grid {
    const page: Rect = { left: 0, top: 0, ...size };
    const placed = placeNode(tree, page);

    const getRect = (node: LayoutNode) => placed.find(other => other.node === node)?.rect ?? page;
    const getParent = (node: LayoutNode) => placed.find(other => other.node === node)?.parent ?? null;
    const getNode = (id: ModuleId) =>
        placed.find(({ node }) => !isSplit(node) && getModuleIds(node).includes(id))?.node as ModuleNode | undefined;

    const modules: Grid["modules"] = {};
    const nodes: Grid["nodes"] = {};

    for (const { node, rect } of placed) {
        if (isSplit(node)) continue;

        // Con alto de sobra, el directo no se estira: el vídeo es siempre 16:9.
        const height = node.module === "stream" ? Math.min(rect.height, streamHeight(rect.width)) : rect.height;

        for (const id of getModuleIds(node)) {
            modules[id] = { ...rect, height };
            nodes[id] = node;
        }
    }

    const getWidthData = (split: SplitNode) => ({
        sizes: split.children.map(child => getRect(child).width),
        mins: split.children.map(getMinWidth)
    });

    /** La fila más interior en la que está el directo: de su ancho ahí sale su alto. */
    const streamRow = placed
        .map(({ node }) => node)
        .filter((node): node is SplitNode => isSplit(node) && node.direction === "row" && getModuleIds(node).includes("stream"))
        .at(-1);

    function setStreamHeight(row: SplitNode, height: number): LayoutNode {
        const index = row.children.findIndex(child => getModuleIds(child).includes("stream"));
        const other = index + 1 < row.children.length ? index + 1 : index - 1;

        return resizePair(tree, row, getWidthData(row), [index, other], streamWidth(height));
    }

    /** Cómo cambia de alto un hijo de una columna; null si no puede. */
    function getHeightResizer(split: SplitNode, index: number): ((value: number) => LayoutNode) | null {
        const sizes = split.children.map(child => getRect(child).height);
        const mins = split.children.map(getMinHeight);

        if (isRigid(split.children[index])) {
            const max = sum(sizes) - sum(mins) + mins[index];

            return streamRow ? value => setStreamHeight(streamRow, clamp(value, mins[index], max)) : null;
        }

        const below = split.children.findIndex((child, position) => position > index && !isRigid(child));

        if (below >= 0) return value => resizePair(tree, split, { sizes, mins }, [index, below], value);

        // Debajo solo está el directo: crece lo que encoge este.
        return streamRow ? value => setStreamHeight(streamRow, (modules.stream?.height ?? 0) + sizes[index] - value) : null;
    }

    const handles = placed.flatMap(({ node: split, rect }, position): Handle[] => {
        if (!isSplit(split)) return [];

        const row = split.direction === "row";

        return split.children.slice(0, -1).flatMap((child, index) => {
            const childRect = getRect(child);
            const resize = row
                ? (value: number) => resizePair(tree, split, getWidthData(split), [index, index + 1], value)
                : getHeightResizer(split, index);
            if (!resize) return [];

            return {
                key: `${position}-${index}`,
                orientation: row ? "vertical" : "horizontal",
                ids: getModuleIds(child),
                rect: row
                    ? { ...rect, left: childRect.left + childRect.width, width: GAP }
                    : { ...rect, top: childRect.top + childRect.height, height: GAP },
                value: row ? childRect.width : childRect.height,
                resize
            };
        });
    });

    /** A un lado de la página entera. */
    function getPageTarget(side: Side): Target {
        if (isSplit(tree) && tree.direction === toDirection(side)) {
            return { split: tree, index: isAfter(side) ? tree.children.length : 0 };
        }

        return { node: tree, side, share: 0.25 };
    }

    function findTarget(point: Point): { target: Target; highlight: Rect } | null {
        // El borde de la página, aunque el puntero se salga.
        const pageEdge = getEdge(page, point, ALL_SIDES);

        if (pageEdge.distance < EDGE_REACH) {
            return { target: getPageTarget(pageEdge.side), highlight: getSlice(page, pageEdge.side, BAND) };
        }

        // Los huecos entre dos módulos o grupos de módulos.
        for (const { node: split, rect } of placed) {
            if (!isSplit(split)) continue;

            for (const [index, child] of split.children.slice(0, -1).entries()) {
                const { left, top, width, height } = getRect(child);
                const extra = (BAND - GAP) / 2;
                const row = split.direction === "row";
                const gap = row ? { ...rect, left: left + width, width: GAP } : { ...rect, top: top + height, height: GAP };

                if (!contains(gap, point, GAP_REACH)) continue;

                const highlight = row
                    ? { ...gap, left: gap.left - extra, width: BAND }
                    : { ...gap, top: gap.top - extra, height: BAND };

                return { target: { split, index: index + 1 }, highlight };
            }
        }

        // El borde de un grupo de dentro, cuando ahí hay varios módulos y no valdría el lado de ninguno.
        for (const { node: split, rect, parent } of placed) {
            if (!isSplit(split) || !parent || !contains(rect, point)) continue;

            const { side, distance } = getEdge(rect, point, split.direction === "row" ? ["left", "right"] : ["top", "bottom"]);
            const index = isAfter(side) ? split.children.length : 0;
            const child = split.children[isAfter(side) ? index - 1 : 0];

            if (distance < INNER_EDGE_REACH && isSplit(child)) {
                return { target: { split, index }, highlight: getSlice(rect, side, BAND) };
            }
        }

        // En el centro del módulo que está debajo, en su mismo sitio; si no, el lado más cercano, en proporción a su tamaño.
        const over = placed.find(({ node, rect }) => !isSplit(node) && contains(rect, point));
        if (!over) return null;

        const { left, top, width, height } = over.rect;
        const { side, distance } = getEdge(
            { left: 0, top: 0, width: 1, height: 1 },
            { x: (point.x - left) / width, y: (point.y - top) / height },
            ALL_SIDES
        );

        if (distance > STACK_REACH && !isSplit(over.node) && getModuleIds(over.node).every(isStackable)) {
            return { target: { stack: over.node }, highlight: over.rect };
        }

        return {
            target: { node: over.node, side, share: 0.5 },
            highlight: getSlice(over.rect, side, (toDirection(side) === "row" ? width : height) / 2)
        };
    }

    function drop(id: ModuleId, point: Point): Drop | null {
        const module = getNode(id);
        const found = findTarget(point);
        if (!module || !found) return null;

        // Si comparte sitio, sale de ahí: a un lado de su propio sitio también vale.
        const stacked = isStack(module);
        let { target } = found;

        if ("stack" in target) {
            if (!isStackable(id) || target.stack === module) return null;
        } else if ("node" in target) {
            const { node, side } = target;
            const parent = getParent(node);

            if (node === module && !stacked) return null;

            // Los dos en la misma fila o columna: solo cambia el orden.
            if (!stacked && parent?.direction === toDirection(side) && parent.children.includes(module)) {
                target = { split: parent, index: parent.children.indexOf(node) + (isAfter(side) ? 1 : 0) };
            }
        }

        if ("split" in target && !stacked) {
            const index = target.split.children.indexOf(module);

            // Donde ya estaba.
            if (index >= 0 && (target.index === index || target.index === index + 1)) return null;
        }

        return { highlight: found.highlight, layout: insertNode(tree, target, id, module) };
    }

    /**
     * Con una flecha, el módulo sale de su grupo y hace una fila o una columna nueva; si ya la tenía para él, entra en la de
     * al lado.
     */
    function move(id: ModuleId, key: string): LayoutNode | null {
        const side = ARROWS[key];
        const module = getNode(id);
        if (!side || !module) return null;

        const direction = toDirection(side);
        const after = isAfter(side);
        const parent = getParent(module);
        const insert = (target: Target) => insertNode(tree, target, id, module);

        // Si comparte sitio, sale de ahí hacia ese lado.
        if (isStack(module)) return insert({ node: module, side, share: 0.5 });

        if (parent?.direction === direction) {
            const index = parent.children.indexOf(module);
            const sibling = parent.children[index + (after ? 1 : -1)];

            if (sibling && isSplit(sibling)) return insert({ split: sibling, index: sibling.children.length });
            if (sibling && direction === "row") return insert({ node: sibling, side: "bottom", share: 0.5 });
            if (sibling) return insert({ split: parent, index: after ? index + 2 : index - 1 });
        }

        let child: LayoutNode | null = parent;

        while (child) {
            const ancestor: SplitNode | null = getParent(child);

            if (ancestor?.direction === direction) {
                return insert({ split: ancestor, index: ancestor.children.indexOf(child) + (after ? 1 : 0) });
            }

            child = ancestor;
        }

        return isSplit(tree) && tree.direction !== direction ? insert(getPageTarget(side)) : null;
    }

    return { modules, nodes, handles, drop, move };
}
