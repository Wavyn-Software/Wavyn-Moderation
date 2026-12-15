// src/components/ui/ToastContainer.tsx

import { AnimatePresence, motion } from "framer-motion";

import Toast, { type ToastData } from "@/components/ui/Toast";

interface Props {
    toasts: ToastData[];

    onClose(id: string): void;
}

/**
 * Pila de toasts con animación de entrada y de salida; el resto se
 * recoloca suavemente cuando uno desaparece.
 */
export default function ToastContainer({ toasts, onClose }: Readonly<Props>) {
    return (
        <div
            className="toast-container"
            aria-live="polite"
            aria-atomic="false"
        >
            <AnimatePresence initial={false}>
                {toasts.map(toast => (
                    <motion.div
                        key={toast.id}
                        layout
                        initial={{ opacity: 0, x: 24, scale: 0.98 }}
                        animate={{ opacity: 1, x: 0, scale: 1 }}
                        exit={{ opacity: 0, x: 24, scale: 0.98, transition: { duration: 0.18 } }}
                        transition={{ duration: 0.22, ease: "easeOut" }}
                    >
                        <Toast
                            toast={toast}
                            onClose={onClose}
                        />
                    </motion.div>
                ))}
            </AnimatePresence>
        </div>
    );
}
