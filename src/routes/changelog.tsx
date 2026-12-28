// src/routes/changelog.tsx

import { t } from "@wavyn/core/i18n";
import type { Route } from "./+types/changelog";
import PageHeader from "@wavyn/core/components/Layout/PageHeader";
import ChangelogComponent from "@wavyn/core/components/Update/ChangelogComponent";

export const meta: Route.MetaFunction = () => [{ title: "Changelog · Wavyn - Moderation" }];

export default function ChangelogPage() {
    return (
        <main className="changelog-page">
            <PageHeader
                title="Changelog"
                subtitle={t("moderation.changelog.appUpdates")}
            />

            <div className="changelog-page-workspace">
                <ChangelogComponent />
            </div>
        </main>
    );
}
