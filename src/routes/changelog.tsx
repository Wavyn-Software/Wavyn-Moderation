// src/routes/changelog.tsx

import type { Route } from "./+types/changelog";
import PageHeader from "@/components/Layout/PageHeader";
import ChangelogComponent from "@/components/Update/ChangelogComponent";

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
