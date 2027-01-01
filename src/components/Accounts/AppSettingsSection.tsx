// src/components/Accounts/AppSettingsSection.tsx

import { useEffect, useState } from "react";

import LanguageSelect from "@wavyn/core/components/ui/LanguageSelect";
import { useToast } from "@wavyn/core/toast/ToastContext";
import { apiRequest } from "@wavyn/core/lib/api";

import { t } from "@wavyn/core/i18n";

/** Los ajustes de la aplicación, guardados en el equipo (/api/settings, desktop/src/server/api.rs). */
const AUTO_START = "application.auto_start";
const AUTO_DOWNLOAD = "application.auto_download_updates";
const UPDATE_ON_START = "application.update_on_start";
const SEND_ERRORS = "application.send_errors";

type SettingKey = typeof AUTO_START | typeof AUTO_DOWNLOAD | typeof UPDATE_ON_START | typeof SEND_ERRORS;
type AppSettings = Record<SettingKey, boolean>;

const OPTIONS: { key: SettingKey; title: string; description: string }[] = [
    {
        key: AUTO_START,
        get title() {
            return t("moderation.appSettingsSection.startWithWindows");
        },
        get description() {
            return t("moderation.appSettingsSection.startsTheAppAutomaticallyWhenWindows");
        }
    },
    {
        key: AUTO_DOWNLOAD,
        get title() {
            return t("update.autoDownload");
        },
        get description() {
            return t("update.autoDownloadDescription");
        }
    },
    {
        key: UPDATE_ON_START,
        get title() {
            return t("update.updateOnStart");
        },
        get description() {
            return t("update.updateOnStartDescription");
        }
    },
    {
        key: SEND_ERRORS,
        get title() {
            return t("settings.sendErrors");
        },
        get description() {
            return t("settings.sendErrorsDescription");
        }
    }
];

/** Iniciar con Windows, las actualizaciones y el idioma. */
export default function AppSettingsSection() {
    const toast = useToast();

    const [settings, setSettings] = useState<AppSettings | null>(null);
    const [saving, setSaving] = useState<SettingKey | null>(null);

    useEffect(() => {
        apiRequest<{ key: string; value: string }[]>("/api/settings")
            .then(list => {
                const isOn = (key: SettingKey) => list.some(setting => setting.key === key && setting.value === "true");

                setSettings({
                    [AUTO_START]: isOn(AUTO_START),
                    [AUTO_DOWNLOAD]: isOn(AUTO_DOWNLOAD),
                    [UPDATE_ON_START]: isOn(UPDATE_ON_START),
                    [SEND_ERRORS]: isOn(SEND_ERRORS)
                });
            })
            .catch((error: unknown) => {
                toast.error({
                    title: t("moderation.appSettingsSection.couldntLoadTheSettings"),
                    message: error instanceof Error ? error.message : t("moderation.appSettingsSection.errorLoadingTheSettings")
                });
            });
    }, [toast]);

    async function change(key: SettingKey, value: boolean) {
        setSaving(key);

        try {
            await apiRequest("/api/settings", { method: "PUT", body: { key, value: String(value) } });
            setSettings(current => current && { ...current, [key]: value });
        } catch (error) {
            toast.error({
                title: t("moderation.appSettingsSection.couldntSaveTheSetting"),
                message: error instanceof Error ? error.message : t("moderation.appSettingsSection.errorSavingTheSetting")
            });
        } finally {
            setSaving(null);
        }
    }

    return (
        <section
            className="home-pages"
            data-tutorial="settings"
        >
            <div className="home-pages-header">
                <h2>{t("moderation.appSettingsSection.app")}</h2>
                <p>{t("moderation.appSettingsSection.theyAreSavedOnThisComputer")}</p>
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

                <li className="app-setting app-setting--select">
                    <span className="app-setting__text">
                        <strong>{t("moderation.settings.language")}</strong>
                        <small>{t("moderation.settings.languageDescription")}</small>
                    </span>
                    <LanguageSelect />
                </li>
            </ul>
        </section>
    );
}
