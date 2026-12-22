// src/components/Accounts/HomePage.tsx

import { LogOut } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import ChannelSections from "@/components/Accounts/ChannelSections";
import LiveSection from "@/components/Accounts/LiveSection";
import { useToast } from "@/components/Toast/ToastContext";
import { APP_VERSION } from "@/config/app";
import useLiveTargets from "@/hooks/useLiveTargets";
import useProfile from "@/hooks/useProfile";
import { apiRequest } from "@/lib/api";
import type { Profile } from "@/shared/Profile";

export default function HomePage({ initialProfile }: Readonly<{ initialProfile: Profile }>) {
    const toast = useToast();

    const [profile] = useProfile(initialProfile);
    const { targets, errors } = useLiveTargets();
    const [signingOut, setSigningOut] = useState(false);

    async function signOut() {
        setSigningOut(true);

        try {
            await apiRequest("/api/auth/signout", { method: "POST" });
            window.location.assign("/");
        } catch (error) {
            setSigningOut(false);
            toast.error({
                title: "No se pudo cerrar la sesión",
                message: error instanceof Error ? error.message : "Error al cerrar la sesión."
            });
        }
    }

    return (
        <main className="home">
            <header className="home-header">
                <div className="home-header-title">
                    <img
                        src="/Wavyn-APP.png"
                        alt=""
                    />
                    <div>
                        <h1>Wavyn - Moderation</h1>
                        <p>Moderación de tus directos.</p>
                    </div>
                </div>

                <div className="home-header-actions">
                    <Link
                        to="/update"
                        className="home-header-version"
                        title="Buscar actualizaciones"
                    >
                        v{APP_VERSION}
                    </Link>

                    <Link
                        to="/profile"
                        className="home-user"
                        title="Ver tu perfil"
                    >
                        {profile.avatarUrl && (
                            <img
                                src={profile.avatarUrl}
                                alt=""
                                referrerPolicy="no-referrer"
                            />
                        )}
                        <strong>{profile.name}</strong>
                    </Link>

                    <button
                        type="button"
                        className="panel-button"
                        disabled={signingOut}
                        onClick={() => void signOut()}
                    >
                        <LogOut size={14} />
                        Salir
                    </button>
                </div>
            </header>

            <LiveSection
                targets={targets}
                errors={errors}
            />

            <ChannelSections
                profile={profile}
                targets={targets}
            />
        </main>
    );
}
