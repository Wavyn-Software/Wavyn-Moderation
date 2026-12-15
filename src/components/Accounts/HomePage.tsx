// src/components/Accounts/HomePage.tsx

import { LogOut, MessageSquareText } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";

import AccountsSection from "@/components/Accounts/AccountsSection";
import ChannelList from "@/components/Accounts/ChannelList";
import { useToast } from "@/components/Toast/ToastContext";
import useProfile from "@/hooks/useProfile";
import { apiRequest } from "@/lib/api";
import type { Profile } from "@/shared/Profile";

/** Resultado de vincular una cuenta, para avisar al volver de la plataforma. */
export interface LinkNotice {
    type: "success" | "error";
    title: string;
    message: string;
}

interface Props {
    initialProfile: Profile;
    notice: LinkNotice | null;
}

export default function HomePage({ initialProfile, notice }: Readonly<Props>) {
    const toast = useToast();
    const navigate = useNavigate();

    const [profile, setProfile] = useProfile(initialProfile);
    const [signingOut, setSigningOut] = useState(false);

    const { showToast } = toast;

    useEffect(() => {
        if (!notice) return;

        showToast(notice.type, { id: "link", title: notice.title, message: notice.message, duration: 7000 });
        // Para que el aviso no vuelva a salir al recargar.
        void navigate("/", { replace: true });
    }, [notice, showToast, navigate]);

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
                        <h1>Wavyn - Web</h1>
                        <p>Moderación de tus directos.</p>
                    </div>
                </div>

                <div className="home-header-actions">
                    <span className="home-user">
                        {profile.avatarUrl && (
                            <img
                                src={profile.avatarUrl}
                                alt=""
                                referrerPolicy="no-referrer"
                            />
                        )}
                        <strong>{profile.name}</strong>
                    </span>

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

            <Link
                to="/panel"
                className="home-card"
            >
                <div className="home-card-top">
                    <div className="home-card-icon">
                        <MessageSquareText size={26} />
                    </div>

                    <div className="home-card-content">
                        <h2>Multi Chat</h2>
                        <p>Los chats de Twitch, Kick y YouTube juntos: banea, silencia, borra mensajes y responde.</p>
                    </div>
                </div>

                <span className="home-card-link">Abrir</span>
            </Link>

            <AccountsSection
                profile={profile}
                onChange={setProfile}
            />

            <section className="home-pages">
                <div className="home-pages-header">
                    <h2>Canales que moderas</h2>
                    <p>El tuyo u otro en el que seas moderador. Es el chat que se abre en el Multi Chat.</p>
                </div>

                <ChannelList
                    profile={profile}
                    onChange={setProfile}
                />
            </section>
        </main>
    );
}
