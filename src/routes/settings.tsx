// src/routes/settings.tsx

import { t } from "@wavyn/core/i18n";
import type { Route } from "./+types/settings";

export const meta: Route.MetaFunction = () => [{ title: `${t("moderation.settings.title")} · Wavyn - Moderation` }];

export { default } from "@/components/Accounts/SettingsPage";
