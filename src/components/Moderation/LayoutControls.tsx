// src/components/Moderation/LayoutControls.tsx

import { Check, Lock, LockOpen, Plus, RotateCcw } from "lucide-react";

import { t } from "@wavyn/core/i18n";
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
                            title={t("moderation.layoutControls.goBackToTheOriginalSections")}
                            onClick={onReset}
                        >
                            <RotateCcw size={14} />
                            {t("common.reset")}
                        </button>
                    )}

                    <fieldset
                        className="moderation-tabs moderation-sections"
                        aria-label={t("moderation.layoutControls.pageSections")}
                    >
                        {MODULE_IDS.map(id => {
                            const module = modules[id];
                            if (!module) return null;

                            const present = getModuleIds(layout).includes(id);
                            const removable = isRemovable(id);
                            const StateIcon = !removable ? Lock : present ? Check : Plus;
                            const { icon: ModuleIcon, title } = module;
                            const hint = !removable
                                ? t("moderation.layoutControls.cantBeRemoved")
                                : present
                                  ? t("moderation.layoutControls.removeFromThePage")
                                  : t("moderation.layoutControls.addToThePage");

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
                aria-label={t("moderation.layoutControls.lockPageEditing")}
                title={
                    editing
                        ? t("moderation.layoutControls.lockEditing")
                        : t("moderation.layoutControls.unlockToMoveTheSectionsResize")
                }
                onClick={() => onEditingChange(!editing)}
            >
                <LockIcon size={14} />
            </button>
        </>
    );
}
