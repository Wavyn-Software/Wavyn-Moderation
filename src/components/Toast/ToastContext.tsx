// src/components/Toast/ToastContext.tsx

import { type ReactNode, createContext, useCallback, useContext, useMemo, useRef, useState } from "react";

import ToastContainer from "@/components/ui/ToastContainer";

import type { ToastData, ToastType } from "@/components/ui/Toast";

interface ToastOptions {
    /** Con un id fijo, el toast existente se actualiza en lugar de añadir otro. */
    id?: string;

    title: string;

    message?: string;

    /** 0 = no se cierra solo. */
    duration?: number;

    /** Muestra un spinner en lugar del icono. */
    loading?: boolean;

    /** Clic en el toast; lo cierra. */
    onClick?: () => void;

    /** Qué hace el clic ("Ir al dashboard"). */
    actionLabel?: string;
}

interface ToastContextValue {
    showToast(type: ToastType, options: ToastOptions): void;

    success(options: ToastOptions): void;

    error(options: ToastOptions): void;

    warning(options: ToastOptions): void;

    info(options: ToastOptions): void;

    dismiss(id: string): void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

interface Props {
    children: ReactNode;
}

export function ToastProvider({ children }: Readonly<Props>) {
    const [toasts, setToasts] = useState<ToastData[]>([]);

    const timers = useRef(new Map<string, number>());

    const dismiss = useCallback((id: string) => {
        window.clearTimeout(timers.current.get(id));
        timers.current.delete(id);

        setToasts(current => current.filter(toast => toast.id !== id));
    }, []);

    const showToast = useCallback(
        (type: ToastType, options: ToastOptions) => {
            const id = options.id ?? crypto.randomUUID();

            const duration = options.duration ?? 5000;

            const toast: ToastData = {
                id,
                type,
                title: options.title,
                message: options.message,
                duration,
                loading: options.loading,
                onClick: options.onClick,
                actionLabel: options.actionLabel
            };

            setToasts(current =>
                current.some(item => item.id === id) ? current.map(item => (item.id === id ? toast : item)) : [...current, toast]
            );

            window.clearTimeout(timers.current.get(id));
            timers.current.delete(id);

            if (duration > 0) {
                timers.current.set(
                    id,
                    window.setTimeout(() => dismiss(id), duration)
                );
            }
        },
        [dismiss]
    );

    const success = useCallback(
        (options: ToastOptions) => {
            showToast("success", options);
        },
        [showToast]
    );

    const error = useCallback(
        (options: ToastOptions) => {
            showToast("error", options);
        },
        [showToast]
    );

    const warning = useCallback(
        (options: ToastOptions) => {
            showToast("warning", options);
        },
        [showToast]
    );

    const info = useCallback(
        (options: ToastOptions) => {
            showToast("info", options);
        },
        [showToast]
    );

    const value = useMemo<ToastContextValue>(
        () => ({
            showToast,
            success,
            error,
            warning,
            info,
            dismiss
        }),
        [showToast, success, error, warning, info, dismiss]
    );

    return (
        <ToastContext.Provider value={value}>
            {children}

            <ToastContainer
                toasts={toasts}
                onClose={dismiss}
            />
        </ToastContext.Provider>
    );
}

export function useToast() {
    const context = useContext(ToastContext);

    if (!context) {
        throw new Error("useToast debe utilizarse dentro de un ToastProvider.");
    }

    return context;
}
