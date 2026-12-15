// src/routes/home.tsx

import type { Route } from "./+types/home";
import { getProfile } from "@/.server/profile";
import { getSessionUser } from "@/.server/session";
import HomePage, { type LinkNotice } from "@/components/Accounts/HomePage";
import LoginPage from "@/components/Accounts/LoginPage";
import { authErrorMessage } from "@/shared/authErrors";
import { isProvider, PROVIDER_LABELS } from "@/shared/Profile";

/** `?provider=&error=` o `?provider=&linked=`, con los que vuelve /api/auth/callback/:provider. */
function getNotice(query: URLSearchParams): LinkNotice | null {
    const provider = query.get("provider");
    const error = query.get("error");
    const label = isProvider(provider) ? PROVIDER_LABELS[provider] : "la cuenta";

    if (error) return { type: "error", title: `No se pudo conectar ${label}`, message: authErrorMessage(error) };
    if (!query.has("linked")) return null;

    return { type: "success", title: `${label} vinculado`, message: "Ya puedes entrar también con esta cuenta." };
}

export async function loader({ request }: Route.LoaderArgs) {
    const user = await getSessionUser(request);

    return { profile: user && (await getProfile(user)), notice: getNotice(new URL(request.url).searchParams) };
}

export default function Page({ loaderData: { profile, notice } }: Route.ComponentProps) {
    return profile ? (
        <HomePage
            initialProfile={profile}
            notice={notice}
        />
    ) : (
        <LoginPage error={notice?.type === "error" ? notice.message : undefined} />
    );
}
