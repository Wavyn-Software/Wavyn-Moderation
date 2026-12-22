// src/routes/panel.tsx

import { redirect } from "react-router";

import type { Route } from "./+types/panel";
import MultiChatPanel from "@/components/MultiChat/MultiChatPanel";
import { loadProfile } from "@/lib/profile";

export const meta: Route.MetaFunction = () => [{ title: "Multi Chat · Wavyn - Moderation" }];

export async function clientLoader() {
    const profile = await loadProfile();
    if (!profile) throw redirect("/");

    return { profile };
}

export default function Page({ loaderData: { profile } }: Route.ComponentProps) {
    return <MultiChatPanel initialProfile={profile} />;
}
