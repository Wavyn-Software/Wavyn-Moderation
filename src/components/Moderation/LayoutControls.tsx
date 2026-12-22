// src/components/Moderation/LayoutControls.tsx

import { Check, Lock, LockOpen, Plus, RotateCcw } from "lucide-react";

import type { Module } from "@/components/Moderation/ModuleGrid";
import {
    addModule,
    getModuleIds,
    isRemovable,
    type LayoutNode,
    MODULE_IDS,
    type ModuleId,
    removeModule
} from "@/components/Moderation/moduleLayout";

interface Props {
    modules: Partial<Record<ModuleId, Module>>;
    layout: LayoutNode;
    /** Si algo no está como al principio. */
    changed: boolean;
    editing: boolean;
    onEditingChange: (editing: boolean) => void;
    onChange: (layout: LayoutNode) => void;
    onReset: () => void;
}

/** El candado de la página y, abierto, las secciones que se pueden poner y quitar. */
export default function LayoutControls({
    modules,
    layout,
    changed,
    editing,
    onEditingChange,
    onChange,
    onReset
}: Readonly<Props>) {
    const LockIcon = editing ? LockOpen : Lock;

    return (
        <>
            {editing && (
                <>
                    {changed && (
                        <button
                            type="button"
                            className="panel-button"
                            title="Volver a las secciones, el orden y el tamaño originales"
                            onClick={onReset}
                        >
                            <RotateCcw size={14} />
                            Restablecer
                        </button>
                    )}

                    <fieldset
                        className="moderation-tabs moderation-sections"
                        aria-label="Secciones de la página"
                    >
                        {MODULE_IDS.map(id => {
                            const module = modules[id];
                            if (!module) return null;

                            const present = getModuleIds(layout).includes(id);
                            const removable = isRemovable(id);
                            const StateIcon = !removable ? Lock : present ? Check : Plus;
                            const { icon: ModuleIcon, title } = module;
                            const hint = !removable
                                ? "no se puede quitar"
                                : present
                                  ? "quitar de la página"
                                  : "añadir a la página";

                            return (
                                <button
                                    key={id}
                                    type="button"
                                    aria-pressed={present}
                                    aria-disabled={!removable}
                                    aria-label={title}
                                    title={`${title}: ${hint}`}
                                    onClick={() => {
                                        if (removable) onChange(present ? removeModule(layout, id) : addModule(layout, id));
                                    }}
                                >
                                    <StateIcon size={13} />
                                    <ModuleIcon
                                        className="moderation-sections__icon"
                                        size={14}
                                    />
                                    <span>{title}</span>
                                </button>
                            );
                        })}
                    </fieldset>
                </>
            )}

            <button
                type="button"
                className="panel-button moderation-lock"
                aria-pressed={!editing}
                aria-label="Bloquear la edición de la página"
                title={
                    editing
                        ? "Bloquear la edición"
                        : "Desbloquear para mover las secciones, cambiar su tamaño, añadirlas o quitarlas"
                }
                onClick={() => onEditingChange(!editing)}
            >
                <LockIcon size={14} />
            </button>
        </>
    );
}
