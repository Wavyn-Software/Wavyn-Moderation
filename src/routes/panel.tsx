// src/routes/panel.tsx

import { redirect } from "react-router";

import type { Route } from "./+types/panel";
import { getProfile } from "@/.server/profile";
import { getSessionUser } from "@/.server/session";
import MultiChatPanel from "@/components/MultiChat/MultiChatPanel";

export const meta: Route.MetaFunction = () => [{ title: "Multi Chat · Wavyn - Moderation" }];

export async function loader({ request }: Route.LoaderArgs) {
    const user = await getSessionUser(request);
    if (!user) throw redirect("/");

    return { profile: await getProfile(user) };
}

export default function Page({ loaderData: { profile } }: Route.ComponentProps) {
    return <MultiChatPanel initialProfile={profile} />;
}
