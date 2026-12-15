// src/components/ui/ConfirmModal.tsx

interface Props {
    open: boolean;

    title: string;

    message: string;

    confirmText?: string;

    cancelText?: string;

    /** Texto del botón de confirmar mientras `loading` es true. */
    loadingText?: string;

    loading?: boolean;

    onConfirm(): void;

    onCancel(): void;
}

export default function ConfirmModal({
    open,
    title,
    message,
    confirmText = "Eliminar",
    cancelText = "Cancelar",
    loadingText = "Eliminando...",
    loading = false,
    onConfirm,
    onCancel
}: Readonly<Props>) {
    if (!open) {
        return null;
    }

    return (
        <div
            className="confirm-modal"
            role="presentation"
            onMouseDown={event => {
                if (event.target === event.currentTarget) {
                    onCancel();
                }
            }}
        >
            <div
                className="confirm-modal-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby="confirm-modal-title"
            >
                <div className="confirm-modal-header">
                    <h2 id="confirm-modal-title">{title}</h2>
                </div>

                <div className="confirm-modal-content">
                    <p>{message}</p>
                </div>

                <div className="confirm-modal-actions">
                    <button
                        type="button"
                        className="confirm-modal-cancel"
                        disabled={loading}
                        onClick={onCancel}
                    >
                        {cancelText}
                    </button>

                    <button
                        type="button"
                        className="confirm-modal-confirm confirm-modal-confirm--danger"
                        disabled={loading}
                        onClick={onConfirm}
                    >
                        {loading ? loadingText : confirmText}
                    </button>
                </div>
            </div>
        </div>
    );
}
