// src/components/Moderation/moduleLayout.ts

export const MODULE_IDS = [
    "stream",
    "chat",
    "activity",
    "rewards",
    "history",
    "automod",
    "modes",
    "unban",
    "terms",
    "info"
] as const;

export type ModuleId = (typeof MODULE_IDS)[number];

export type Direction = "row" | "column";
export type Side = "left" | "right" | "top" | "bottom";

/** Un módulo. El peso es la parte que ocupa de su fila o su columna. */
export interface ModuleNode {
    module: ModuleId;
    weight: number;
}

/** Una fila o una columna. Dentro de una fila solo hay módulos y columnas, y al revés. */
export interface SplitNode {
    direction: Direction;
    children: LayoutNode[];
    weight: number;
}

export type LayoutNode = ModuleNode | SplitNode;

/** El diseño depende del ancho de la ventana: cada uno tiene sus módulos y sus tamaños. */
export type LayoutSize = "wide" | "narrow";

export type PageLayouts = Record<LayoutSize, LayoutNode>;

export const DEFAULT_LAYOUTS: PageLayouts = {
    wide: {
        direction: "row",
        children: [
            {
                direction: "column",
                children: [
                    { module: "stream", weight: 0.6667 },
                    {
                        direction: "row",
                        children: [
                            { module: "activity", weight: 0.3333 },
                            { module: "history", weight: 0.3334 },
                            { module: "automod", weight: 0.3333 }
                        ],
                        weight: 0.3333
                    }
                ],
                weight: 0.64
            },
            {
                direction: "column",
                children: [
                    { module: "chat", weight: 0.6667 },
                    {
                        direction: "row",
                        children: [
                            { module: "rewards", weight: 0.5 },
                            { module: "modes", weight: 0.5 }
                        ],
                        weight: 0.3333
                    }
                ],
                weight: 0.36
            }
        ],
        weight: 1
    },
    // La página no se desplaza: en un móvil no caben todos. Los demás se pueden añadir.
    narrow: {
        direction: "column",
        children: [
            { module: "stream", weight: 0.5 },
            { module: "chat", weight: 0.5 }
        ],
        weight: 1
    }
};

export const isSplit = (node: LayoutNode): node is SplitNode => "children" in node;

export const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

export const getModuleIds = (node: LayoutNode): ModuleId[] =>
    isSplit(node) ? node.children.flatMap(getModuleIds) : [node.module];

/** Los módulos que se pueden quitar de la página: el directo y el chat están siempre. */
export const isRemovable = (id: ModuleId): boolean => id !== "stream" && id !== "chat";

/**
 * El árbol sin un nodo y bien formado: sin filas ni columnas de un solo hijo, ni dentro de otra igual, y con los pesos de
 * cada una sumando 1.
 */
export function normalize(node: LayoutNode, removed?: LayoutNode): LayoutNode | null {
    if (node === removed) return null;
    if (!isSplit(node)) return node;

    const children = node.children.flatMap(child => {
        const next = normalize(child, removed);
        if (!next) return [];
        if (!isSplit(next) || next.direction !== node.direction) return [next];

        return next.children.map(inner => ({ ...inner, weight: inner.weight * next.weight }));
    });

    if (children.length === 0) return null;
    if (children.length === 1) return { ...children[0], weight: node.weight };

    const total = sum(children.map(({ weight }) => weight));
    const round = (weight: number) => Math.max(1, Math.round((weight / total) * 10_000)) / 10_000;

    return { ...node, children: children.map(child => ({ ...child, weight: round(child.weight) })) };
}

/** El árbol con un nodo cambiado por otro. */
export function updateNode(tree: LayoutNode, node: LayoutNode, next: LayoutNode): LayoutNode {
    if (tree === node) return next;
    if (!isSplit(tree)) return tree;

    return { ...tree, children: tree.children.map(child => updateNode(child, node, next)) };
}

/** Dónde poner un módulo: entre los hijos de una fila o columna, o a un lado de un nodo, quitándole esa parte. */
export type Target = { split: SplitNode; index: number } | { node: LayoutNode; side: Side; share: number };

/** El árbol con el módulo en ese sitio; `current`, donde estaba. */
export function insertNode(tree: LayoutNode, target: Target, id: ModuleId, current?: LayoutNode): LayoutNode {
    let next: LayoutNode;

    if ("split" in target) {
        const { split, index } = target;
        const others = split.children.filter(child => child !== current);
        const total = sum(others.map(({ weight }) => weight));
        const moved = current !== undefined && split.children.includes(current);
        // El directo, con la mitad: con menos no se ve.
        const weight = moved ? current.weight : id === "stream" ? total : total / others.length;

        next = updateNode(tree, split, { ...split, children: split.children.toSpliced(index, 0, { module: id, weight }) });
    } else {
        const { node, side } = target;
        const share = id === "stream" ? Math.max(0.5, target.share) : target.share;
        const module: ModuleNode = { module: id, weight: share };
        const rest = { ...node, weight: 1 - share };

        next = updateNode(tree, node, {
            direction: side === "left" || side === "right" ? "row" : "column",
            children: side === "left" || side === "top" ? [module, rest] : [rest, module],
            weight: node.weight
        });
    }

    return normalize(next, current) ?? tree;
}

function findModule(node: LayoutNode, id: ModuleId): LayoutNode | undefined {
    if (!isSplit(node)) return node.module === id ? node : undefined;

    return node.children.map(child => findModule(child, id)).find(Boolean);
}

function findParent(tree: LayoutNode, node: LayoutNode): SplitNode | undefined {
    if (!isSplit(tree)) return undefined;

    return tree.children.includes(node) ? tree : tree.children.map(child => findParent(child, node)).find(Boolean);
}

export const removeModule = (tree: LayoutNode, id: ModuleId): LayoutNode => normalize(tree, findModule(tree, id)) ?? tree;

/** Los módulos que van debajo del directo y los que van debajo del chat, de izquierda a derecha. */
const ROWS: { above: ModuleId; ids: ModuleId[] }[] = [
    { above: "stream", ids: ["activity", "history", "automod"] },
    { above: "chat", ids: ["rewards", "modes"] }
];

/** Pone un módulo donde está en el diseño original: al lado de los de su fila o, si no hay ninguno, debajo. */
export function addModule(tree: LayoutNode, id: ModuleId): LayoutNode {
    const { above, ids } = ROWS.find(row => row.ids.includes(id)) ?? ROWS[0];
    const position = ids.indexOf(id);
    const present = getModuleIds(tree);

    const previous = ids.slice(0, position).findLast(other => present.includes(other));
    const beside = previous ?? ids.slice(position).find(other => present.includes(other));
    const node = findModule(tree, beside ?? above) ?? tree;

    if (!beside) return insertNode(tree, { node, side: "bottom", share: 0.3333 }, id);

    const row = findParent(tree, node);
    if (row?.direction === "row") {
        return insertNode(tree, { split: row, index: row.children.indexOf(node) + (previous ? 1 : 0) }, id);
    }

    return insertNode(tree, { node, side: previous ? "right" : "left", share: 0.5 }, id);
}

function isLayoutNode(value: unknown): value is LayoutNode {
    const { module, direction, children, weight } = (value ?? {}) as Partial<Record<string, unknown>>;

    if (typeof weight !== "number" || !Number.isFinite(weight) || weight <= 0) return false;
    if (children === undefined) return MODULE_IDS.includes(module as ModuleId);

    return (direction === "row" || direction === "column") && Array.isArray(children) && children.every(isLayoutNode);
}

/** Un diseño guardado; el original si no vale porque repite módulos o le falta uno que no se puede quitar. */
function parseLayout(value: unknown, size: LayoutSize): LayoutNode {
    if (!isLayoutNode(value)) return DEFAULT_LAYOUTS[size];

    const ids = getModuleIds(value);
    const valid = new Set(ids).size === ids.length && MODULE_IDS.every(id => isRemovable(id) || ids.includes(id));

    return (valid && normalize(value)) || DEFAULT_LAYOUTS[size];
}

/** Los diseños guardados, o los originales, sin los módulos que el canal no puede tener. */
export function parseLayouts(value: unknown, unavailable: ModuleId[]): PageLayouts {
    const { wide, narrow } = (value ?? {}) as Partial<Record<LayoutSize, unknown>>;
    const parse = (layout: unknown, size: LayoutSize) => unavailable.reduce(removeModule, parseLayout(layout, size));

    return { wide: parse(wide, "wide"), narrow: parse(narrow, "narrow") };
}
