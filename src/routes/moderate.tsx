// src/routes/moderate.tsx

import { data, redirect } from "react-router";

import type { Route } from "./+types/moderate";
import { HttpError } from "@/.server/http";
import { getModerationTarget } from "@/.server/live";
import { getProfile } from "@/.server/profile";
import { getSessionUser } from "@/.server/session";
import ModerationPage from "@/components/Moderation/ModerationPage";

export const meta: Route.MetaFunction = ({ loaderData }) => [
    { title: `${(loaderData as { name?: string } | undefined)?.name ?? "Moderación"} · Wavyn - Moderation` }
];

export async function loader({ request, params }: Route.LoaderArgs) {
    const user = await getSessionUser(request);
    if (!user) throw redirect("/");

    const profile = await getProfile(user);

    try {
        const target = await getModerationTarget(profile, params.id);
        if (!target) throw data(null, { status: 404 });

        return { profile, ...target };
    } catch (error) {
        if (!(error instanceof HttpError)) throw error;

        // Falta la cuenta o hay que volver a conectarla: se hace en el perfil.
        if (error.status === 409) throw redirect("/profile");

        throw data(error.message, { status: error.status });
    }
}

export default function Page({ loaderData: { profile, name, channels }, params }: Route.ComponentProps) {
    return (
        <ModerationPage
            // Al pasar de un canal a otro, se empieza de cero.
            key={params.id}
            name={name}
            channels={channels}
            initialProfile={profile}
        />
    );
}
