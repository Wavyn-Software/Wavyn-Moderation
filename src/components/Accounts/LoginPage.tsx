// src/components/Accounts/LoginPage.tsx

import { TriangleAlert } from "lucide-react";

import SimpleIconComponent from "@wavyn/core/components/Icons/SimpleIconComponent";
import { PROVIDER_ICONS, providerStyle, signInUrl } from "@/lib/providers";
import { PROVIDER_LABELS, PROVIDERS } from "@/shared/Profile";

export default function LoginPage({ error }: Readonly<{ error?: string }>) {
    return (
        <main className="login">
            <section className="login-card">
                <img
                    src="/Wavyn-Moderation.png"
                    alt=""
                />

                <h1>Wavyn - Moderation</h1>
                <p>Modera los canales de Twitch, Kick y YouTube en los que eres moderador, desde un solo sitio.</p>

                {error && (
                    <p
                        className="login-error"
                        role="alert"
                    >
                        <TriangleAlert size={14} />
                        <span>{error}</span>
                    </p>
                )}

                <div className="login-providers">
                    {PROVIDERS.map(provider => (
                        // Un enlace normal, no <Link>: la ruta es de la aplicación y lleva a la página de la plataforma.
                        <a
                            key={provider}
                            href={signInUrl(provider)}
                            className="login-provider"
                            style={providerStyle(provider)}
                        >
                            <SimpleIconComponent
                                icon={PROVIDER_ICONS[provider]}
                                size={18}
                            />
                            Continuar con {PROVIDER_LABELS[provider]}
                        </a>
                    ))}
                </div>

                <small>Conecta cualquiera de ellas; después podrás vincular las demás desde tu perfil.</small>
            </section>
        </main>
    );
}
