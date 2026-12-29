// src/routes/profile.tsx

import { redirect } from "react-router";

import { t } from "@wavyn/core/i18n";
import type { Route } from "./+types/profile";
import ProfilePage from "@/components/Accounts/ProfilePage";
import { loadProfile } from "@/lib/profile";
import { getLinkNotice } from "@/shared/linkNotice";

export const meta: Route.MetaFunction = () => [{ title: `${t("moderation.profilePage.profile")} · Wavyn - Moderation` }];

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
    const { search, searchParams } = new URL(request.url);
    const profile = await loadProfile();

    // La página de conectar una cuenta muestra el error, si lo hay.
    if (!profile) throw redirect(`/${search}`);

    return { profile, notice: getLinkNotice(searchParams) };
}

export default function Page({ loaderData: { profile, notice } }: Route.ComponentProps) {
    return (
        <ProfilePage
            initialProfile={profile}
            notice={notice}
        />
    );
}
