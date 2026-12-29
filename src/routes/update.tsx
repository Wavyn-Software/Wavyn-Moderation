// src/routes/update.tsx

import UpdatePage from "@wavyn/core/components/Update/UpdatePage";
import useAppUpdate from "@wavyn/core/hooks/useAppUpdate";
import { t } from "@wavyn/core/i18n";

import type { Route } from "./+types/update";
import { APP_VERSION } from "@/config/app";

export const meta: Route.MetaFunction = () => [{ title: `${t("update.title")} · Wavyn - Moderation` }];

export default function Page() {
    const available = useAppUpdate();

    return (
        <UpdatePage
            app="Wavyn - Moderation"
            currentVersion={APP_VERSION}
            announcedVersion={available}
        />
    );
}
