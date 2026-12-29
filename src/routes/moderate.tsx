// src/routes/moderate.tsx

import { data, redirect } from "react-router";

import { t } from "@wavyn/core/i18n";
import type { Route } from "./+types/moderate";
import ModerationPage from "@/components/Moderation/ModerationPage";
import { ApiError, apiRequest } from "@wavyn/core/lib/api";
import type { Channels, Profile } from "@/shared/Profile";

export const meta: Route.MetaFunction = ({ loaderData }) => [
    {
        title: `${(loaderData as { name?: string } | undefined)?.name ?? t("moderation.moderate.moderation")} · Wavyn - Moderation`
    }
];

interface ModerationTarget {
    profile: Profile;
    name: string;
    channels: Channels;
}

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
    try {
        return await apiRequest<ModerationTarget>(`/api/moderate/${encodeURIComponent(params.id)}`);
    } catch (error) {
        if (!(error instanceof ApiError)) throw error;

        // Sin cuentas, a conectar una; si falta la de la plataforma o hay que volver a conectarla, al perfil.
        if (error.status === 401) throw redirect("/");
        if (error.status === 409) throw redirect("/profile");
        if (error.status === 404) throw data(null, { status: 404 });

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
