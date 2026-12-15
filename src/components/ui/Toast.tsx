// src/components/ui/Toast.tsx

import { AlertCircle, CheckCircle2, Info, LoaderCircle, TriangleAlert, X } from "lucide-react";

export type ToastType = "success" | "error" | "warning" | "info";

export interface ToastData {
    id: string;

    type: ToastType;

    title: string;

    message?: string;

    duration?: number;

    /** Muestra un spinner en lugar del icono. */
    loading?: boolean;

    /** Clic en el toast (p. ej. ir a la página donde se arregla). Lo cierra. */
    onClick?: () => void;

    /** Texto bajo el mensaje que indica qué hace el clic ("Ir al dashboard"). */
    actionLabel?: string;
}

interface Props {
    toast: ToastData;

    onClose(id: string): void;
}

const icons = {
    success: CheckCircle2,
    error: AlertCircle,
    warning: TriangleAlert,
    info: Info
};

export default function Toast({ toast, onClose }: Readonly<Props>) {
    const Icon = toast.loading ? LoaderCircle : icons[toast.type];

    const clickable = Boolean(toast.onClick);

    const activate = () => {
        toast.onClick?.();
        onClose(toast.id);
    };

    return (
        <div
            className={`toast toast--${toast.type} ${clickable ? "toast--clickable" : ""}`}
            {...(clickable
                ? {
                      role: "button",
                      tabIndex: 0,
                      onClick: activate,
                      onKeyDown: (event: React.KeyboardEvent) => {
                          if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              activate();
                          }
                      }
                  }
                : {})}
        >
            <div className="toast-icon">
                <Icon
                    size={18}
                    className={toast.loading ? "toast-spinner" : undefined}
                />
            </div>

            <div className="toast-content">
                <strong>{toast.title}</strong>

                {toast.message && <span>{toast.message}</span>}

                {toast.actionLabel && <span className="toast-action">{toast.actionLabel} →</span>}
            </div>

            <button
                type="button"
                className="toast-close"
                aria-label="Cerrar notificación"
                onClick={event => {
                    // Cerrar no ejecuta el clic del toast.
                    event.stopPropagation();
                    onClose(toast.id);
                }}
            >
                <X size={15} />
            </button>
        </div>
    );
}
