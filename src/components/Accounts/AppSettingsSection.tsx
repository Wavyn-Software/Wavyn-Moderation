// src/components/Accounts/AppSettingsSection.tsx

import { useEffect, useState } from "react";

import { useToast } from "@/components/Toast/ToastContext";
import { apiRequest } from "@/lib/api";

/** Los ajustes de la aplicación, guardados en el equipo (desktop/src/server/routes.rs). */
interface AppSettings {
    autoStart: boolean;
    autoOpenWindow: boolean;
}

const OPTIONS: { key: keyof AppSettings; title: string; description: string }[] = [
    {
        key: "autoStart",
        title: "Iniciar con Windows",
        description: "Inicia automáticamente la aplicación cuando se inicia Windows."
    },
    {
        key: "autoOpenWindow",
        title: "Abrir la ventana al iniciar",
        description: "Abre automáticamente la ventana de la aplicación al iniciar; si no, se queda en la bandeja."
    }
];

/** Iniciar con Windows y abrir la ventana al iniciar. */
export default function AppSettingsSection() {
    const toast = useToast();

    const [settings, setSettings] = useState<AppSettings | null>(null);
    const [saving, setSaving] = useState<keyof AppSettings | null>(null);

    useEffect(() => {
        apiRequest<AppSettings>("/api/settings")
            .then(setSettings)
            .catch((error: unknown) => {
                toast.error({
                    title: "No se pudieron cargar los ajustes",
                    message: error instanceof Error ? error.message : "Error al cargar los ajustes."
                });
            });
    }, [toast]);

    async function change(key: keyof AppSettings, value: boolean) {
        setSaving(key);

        try {
            setSettings(await apiRequest<AppSettings>("/api/settings", { method: "PUT", body: { [key]: value } }));
        } catch (error) {
            toast.error({
                title: "No se pudo guardar el ajuste",
                message: error instanceof Error ? error.message : "Error al guardar el ajuste."
            });
        } finally {
            setSaving(null);
        }
    }

    return (
        <section className="home-pages">
            <div className="home-pages-header">
                <h2>Aplicación</h2>
                <p>Se guardan en este equipo.</p>
            </div>

            <ul className="account-list">
                {OPTIONS.map(({ key, title, description }) => {
                    const disabled = settings === null || saving !== null;

                    return (
                        <li
                            key={key}
                            className="app-setting"
                        >
                            <label className={`panel-switch ${disabled ? "panel-switch--disabled" : ""}`}>
                                <input
                                    type="checkbox"
                                    role="switch"
                                    checked={settings?.[key] ?? false}
                                    disabled={disabled}
                                    onChange={({ target }) => void change(key, target.checked)}
                                />
                                <span className="panel-switch__track" />

                                <span className="app-setting__text">
                                    <strong>{title}</strong>
                                    <small>{description}</small>
                                </span>
                            </label>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
