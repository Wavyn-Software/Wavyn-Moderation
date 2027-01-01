// src/components/Accounts/UserMenu.tsx

import { ChevronDown, LogOut, Settings, UserRound } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";

import { useToast } from "@wavyn/core/toast/ToastContext";
import useDropdownPosition from "@wavyn/core/hooks/useDropdownPosition";
import { apiRequest } from "@wavyn/core/lib/api";
import { t } from "@wavyn/core/i18n";
import StableLabel from "@wavyn/core/components/ui/StableLabel";
import type { Profile } from "@/shared/Profile";

/** Tu perfil en la cabecera del inicio: un menú con «Perfil», «Ajustes» y «Cerrar sesión». */
export default function UserMenu({ profile }: Readonly<{ profile: Profile }>) {
    const toast = useToast();
    const navigate = useNavigate();

    const [open, setOpen] = useState(false);
    const [signingOut, setSigningOut] = useState(false);

    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);

    const style = useDropdownPosition(open, triggerRef, menuRef, { fitContent: true });
    const visible = style !== null && style.visibility !== "hidden";

    useEffect(() => {
        if (!open) return;

        const onPointerDown = ({ target }: PointerEvent) => {
            if (!triggerRef.current?.contains(target as Node) && !menuRef.current?.contains(target as Node)) setOpen(false);
        };
        const onBlur = () => setOpen(false);

        document.addEventListener("pointerdown", onPointerDown);
        window.addEventListener("blur", onBlur);

        return () => {
            document.removeEventListener("pointerdown", onPointerDown);
            window.removeEventListener("blur", onBlur);
        };
    }, [open]);

    // Oculto no puede tener el foco: se espera a que esté colocado.
    useEffect(() => {
        if (visible) menuRef.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    }, [visible]);

    function close() {
        setOpen(false);
        triggerRef.current?.focus();
    }

    function onKeyDown(event: KeyboardEvent) {
        const items = [...(menuRef.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)") ?? [])];
        const index = items.indexOf(document.activeElement as HTMLElement);
        const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: items.length - 1 }[event.key];

        if (next !== undefined) items[Math.max(0, Math.min(next, items.length - 1))]?.focus();
        else if (event.key === "Escape" || event.key === "Tab") close();
        else return;

        event.preventDefault();
        event.stopPropagation();
    }

    async function signOut() {
        setSigningOut(true);

        try {
            await apiRequest("/api/auth/signout", { method: "POST" });
            window.location.assign("/");
        } catch (error) {
            setSigningOut(false);
            toast.error({
                title: t("moderation.userMenu.couldntSignOut"),
                message: error instanceof Error ? error.message : t("moderation.userMenu.errorSigningOut")
            });
        }
    }

    return (
        <>
            <button
                ref={triggerRef}
                type="button"
                className="home-user"
                aria-haspopup="menu"
                aria-expanded={open}
                title={t("moderation.userMenu.yourProfile")}
                onClick={() => setOpen(current => !current)}
                onKeyDown={event => {
                    if (event.key !== "ArrowDown") return;

                    event.preventDefault();
                    setOpen(true);
                }}
            >
                {profile.avatarUrl && (
                    <img
                        src={profile.avatarUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                    />
                )}
                <strong>{profile.name}</strong>
                <ChevronDown size={14} />
            </button>

            {open &&
                style &&
                createPortal(
                    <div
                        ref={menuRef}
                        className="form-select-dropdown user-menu"
                        style={style}
                        role="menu"
                        aria-label={t("moderation.userMenu.yourProfile")}
                        onKeyDown={onKeyDown}
                    >
                        <button
                            type="button"
                            role="menuitem"
                            tabIndex={-1}
                            className="form-select-option user-menu__item"
                            onClick={() => {
                                setOpen(false);
                                void navigate("/profile");
                            }}
                        >
                            <UserRound size={14} />
                            {t("moderation.profilePage.profile")}
                        </button>

                        <button
                            type="button"
                            role="menuitem"
                            tabIndex={-1}
                            className="form-select-option user-menu__item"
                            onClick={() => {
                                setOpen(false);
                                void navigate("/settings");
                            }}
                        >
                            <Settings size={14} />
                            {t("moderation.settings.title")}
                        </button>

                        <button
                            type="button"
                            role="menuitem"
                            tabIndex={-1}
                            className="form-select-option user-menu__item user-menu__item--danger"
                            disabled={signingOut}
                            onClick={() => void signOut()}
                        >
                            <LogOut size={14} />
                            <StableLabel
                                options={[t("moderation.userMenu.signOut"), t("moderation.userMenu.signingOut")]}
                                current={signingOut ? 1 : 0}
                            />
                        </button>
                    </div>,
                    document.body
                )}
        </>
    );
}
