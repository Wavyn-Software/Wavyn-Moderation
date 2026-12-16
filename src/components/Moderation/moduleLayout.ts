// src/components/Moderation/moduleLayout.ts

export const MODULE_IDS = ["stream", "chat", "activity", "rewards"] as const;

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
                    { module: "activity", weight: 0.3333 }
                ],
                weight: 0.64
            },
            {
                direction: "column",
                children: [
                    { module: "chat", weight: 0.6667 },
                    { module: "rewards", weight: 0.3333 }
                ],
                weight: 0.36
            }
        ],
        weight: 1
    },
    // La página no se desplaza: en un móvil no caben los cuatro. Los demás se pueden añadir.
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

export const removeModule = (tree: LayoutNode, id: ModuleId): LayoutNode => normalize(tree, findModule(tree, id)) ?? tree;

/** Pone un módulo donde está en el diseño original: la actividad debajo del directo y las recompensas debajo del chat. */
export function addModule(tree: LayoutNode, id: ModuleId): LayoutNode {
    const node = findModule(tree, id === "activity" ? "stream" : "chat") ?? tree;

    return insertNode(tree, { node, side: "bottom", share: 0.3333 }, id);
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

export function parseLayouts(value: unknown): PageLayouts {
    const { wide, narrow } = (value ?? {}) as Partial<Record<LayoutSize, unknown>>;

    return { wide: parseLayout(wide, "wide"), narrow: parseLayout(narrow, "narrow") };
}
