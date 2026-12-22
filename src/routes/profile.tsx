// src/routes/profile.tsx

import { redirect } from "react-router";

import type { Route } from "./+types/profile";
import { getProfile } from "@/.server/profile";
import { getSessionUser } from "@/.server/session";
import ProfilePage from "@/components/Accounts/ProfilePage";
import { getLinkNotice } from "@/shared/linkNotice";

export const meta: Route.MetaFunction = () => [{ title: "Perfil · Wavyn - Moderation" }];

export async function loader({ request }: Route.LoaderArgs) {
    const user = await getSessionUser(request);
    const { search, searchParams } = new URL(request.url);

    // La página de inicio de sesión muestra el error, si lo hay.
    if (!user) throw redirect(`/${search}`);

    return { profile: await getProfile(user), notice: getLinkNotice(searchParams) };
}

export default function Page({ loaderData: { profile, notice } }: Route.ComponentProps) {
    return (
        <ProfilePage
            initialProfile={profile}
            notice={notice}
        />
    );
}
