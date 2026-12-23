// src/routes/changelog.tsx

import type { Route } from "./+types/changelog";
import PageHeader from "@wavyn/core/components/Layout/PageHeader";
import ChangelogComponent from "@wavyn/core/components/Update/ChangelogComponent";

export const meta: Route.MetaFunction = () => [{ title: "Changelog · Wavyn - Moderation" }];

export default function ChangelogPage() {
    return (
        <main className="changelog-page">
            <PageHeader
                title="Changelog"
                subtitle="Actualización de la aplicación"
            />

            <div className="changelog-page-workspace">
                <ChangelogComponent />
            </div>
        </main>
    );
}
