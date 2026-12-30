// src/components/Accounts/SettingsPage.tsx

import PageHeader from "@wavyn/core/components/Layout/PageHeader";
import ProjectLinks from "@wavyn/core/components/Update/ProjectLinks";
import UpdateLinks from "@wavyn/core/components/Update/UpdateLinks";
import useAppUpdate from "@wavyn/core/hooks/useAppUpdate";
import { t } from "@wavyn/core/i18n";
import AppSettingsSection from "@/components/Accounts/AppSettingsSection";
import { APP_VERSION } from "@/config/app";
import { TUTORIALS } from "@/lib/tutorials";

/** Los ajustes de la aplicación en este equipo y su versión; lo de la cuenta está en el perfil. */
export default function SettingsPage() {
    const available = useAppUpdate();

    return (
        <main className="home">
            <PageHeader
                title={t("moderation.settings.title")}
                subtitle={t("moderation.settings.subtitle")}
                tutorial={TUTORIALS.settings}
            />

            <AppSettingsSection />

            <section
                className="home-pages"
                data-tutorial="version"
            >
                <div className="home-pages-header">
                    <h2>{t("moderation.settings.version")}</h2>
                    <p>{t("moderation.settings.versionDescription")}</p>
                </div>

                <UpdateLinks
                    version={APP_VERSION}
                    available={available}
                />
            </section>

            <section className="home-pages">
                <div className="home-pages-header">
                    <h2>{t("project.title")}</h2>
                    <p>{t("project.description")}</p>
                </div>

                <ProjectLinks
                    repository="Wavyn-Moderation"
                    version={APP_VERSION}
                />
            </section>
        </main>
    );
}
