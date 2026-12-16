// src/routes/home.tsx

import { redirect } from "react-router";

import type { Route } from "./+types/home";
import { getProfile } from "@/.server/profile";
import { getSessionUser } from "@/.server/session";
import HomePage from "@/components/Accounts/HomePage";
import LoginPage from "@/components/Accounts/LoginPage";
import { getLinkNotice } from "@/shared/linkNotice";

export async function loader({ request }: Route.LoaderArgs) {
    const user = await getSessionUser(request);
    const { search, searchParams } = new URL(request.url);
    const notice = getLinkNotice(searchParams);

    // Con la sesión iniciada, el aviso es de una cuenta que se estaba vinculando.
    if (user && notice) throw redirect(`/profile${search}`);

    return { profile: user && (await getProfile(user)), error: notice?.type === "error" ? notice.message : undefined };
}

export default function Page({ loaderData: { profile, error } }: Route.ComponentProps) {
    return profile ? <HomePage initialProfile={profile} /> : <LoginPage error={error} />;
}
