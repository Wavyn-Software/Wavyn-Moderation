// src/routes/changelog.tsx

import type { Route } from "./+types/changelog";

export const meta: Route.MetaFunction = () => [{ title: "Changelog · Wavyn - Moderation" }];

export { default } from "@wavyn/core/components/Update/ChangelogPage";
