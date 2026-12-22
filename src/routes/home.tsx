// src/routes/home.tsx

import { redirect } from "react-router";

import type { Route } from "./+types/home";
import HomePage from "@/components/Accounts/HomePage";
import LoginPage from "@/components/Accounts/LoginPage";
import { loadProfile } from "@/lib/profile";
import { getLinkNotice } from "@/shared/linkNotice";

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
    const { search, searchParams } = new URL(request.url);
    const notice = getLinkNotice(searchParams);
    const profile = await loadProfile();

    // Con una cuenta conectada, el aviso es de otra que se estaba vinculando.
    if (profile && notice) throw redirect(`/profile${search}`);

    return { profile, error: notice?.type === "error" ? notice.message : undefined };
}

export default function Page({ loaderData: { profile, error } }: Route.ComponentProps) {
    return profile ? <HomePage initialProfile={profile} /> : <LoginPage error={error} />;
}
