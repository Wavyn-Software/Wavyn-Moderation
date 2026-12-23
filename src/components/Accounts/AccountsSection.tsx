// src/components/Accounts/AccountsSection.tsx

import { Link2, RotateCw, Unlink, UserRound } from "lucide-react";
import { useState } from "react";

import SimpleIconComponent from "@wavyn/core/components/Icons/SimpleIconComponent";
import { useToast } from "@wavyn/core/toast/ToastContext";
import ConfirmModal from "@wavyn/core/components/ui/ConfirmModal";
import { apiRequest } from "@wavyn/core/lib/api";
import { PROVIDER_DESCRIPTIONS, PROVIDER_ICONS, providerStyle, signInUrl } from "@/lib/providers";
import { type LinkedAccount, type Profile, type Provider, PROVIDER_LABELS, PROVIDERS } from "@/shared/Profile";

interface Props {
    profile: Profile;
    onChange: (profile: Profile) => void;
}

/** Las cuentas del perfil: vincular, volver a conectar, desvincular y elegir la que da el nombre y la imagen del perfil. */
export default function AccountsSection({ profile, onChange }: Readonly<Props>) {
    const toast = useToast();

    const [unlinking, setUnlinking] = useState<LinkedAccount | null>(null);
    const [loading, setLoading] = useState(false);
    const [choosing, setChoosing] = useState<Provider | null>(null);

    async function showInProfile(provider: Provider) {
        setChoosing(provider);

        try {
            onChange(
                await apiRequest<Profile>("/api/profile/display", { method: "PUT", body: { platform: provider } })
            );
        } catch (error) {
            toast.error({
                title: "No se pudo cambiar la cuenta del perfil",
                message: error instanceof Error ? error.message : "Error al cambiar la cuenta del perfil."
            });
        } finally {
            setChoosing(null);
        }
    }

    async function unlink() {
        if (!unlinking) return;

        setLoading(true);

        try {
            onChange(await apiRequest<Profile>(`/api/accounts/${unlinking.provider}`, { method: "DELETE" }));
        } catch (error) {
            toast.error({
                title: "No se pudo desvincular la cuenta",
                message: error instanceof Error ? error.message : "Error al desvincular la cuenta."
            });
        } finally {
            setLoading(false);
            setUnlinking(null);
        }
    }

    const onlyOne = profile.accounts.length === 1;

    return (
        <section className="home-pages">
            <div className="home-pages-header">
                <h2>Cuentas vinculadas</h2>
                <p>
                    Puedes iniciar sesión con cualquiera de ellas y entrar siempre en este mismo perfil. Tu perfil muestra el
                    apodo y la imagen de la que elijas.
                </p>
            </div>

            <ul className="account-list">
                {PROVIDERS.map(provider => {
                    const account = profile.accounts.find(item => item.provider === provider);
                    const shown = account !== undefined && profile.display === provider;

                    return (
                        <li
                            key={provider}
                            className="account"
                            style={providerStyle(provider)}
                        >
                            <span className="account__icon">
                                <SimpleIconComponent
                                    icon={PROVIDER_ICONS[provider]}
                                    size={18}
                                />
                            </span>

                            <div className="account__info">
                                <strong>
                                    {PROVIDER_LABELS[provider]}
                                    {shown && !onlyOne && <span className="account__tag">En tu perfil</span>}
                                </strong>
                                {account ? (
                                    <span className="account__who">
                                        {account.avatarUrl && (
                                            <img
                                                src={account.avatarUrl}
                                                alt=""
                                                referrerPolicy="no-referrer"
                                            />
                                        )}
                                        {account.displayName}
                                    </span>
                                ) : (
                                    <span>{PROVIDER_DESCRIPTIONS[provider]}</span>
                                )}

                                {account?.needsReconnect && (
                                    <span className="account__problem">La conexión ya no es válida: vuelve a conectar la cuenta.</span>
                                )}
                            </div>

                            <div className="account__actions">
                                {account?.needsReconnect && (
                                    <a
                                        href={signInUrl(provider)}
                                        className="panel-button panel-button--primary"
                                    >
                                        <RotateCw size={14} />
                                        Reconectar
                                    </a>
                                )}

                                {account && !shown && (
                                    <button
                                        type="button"
                                        className="panel-button"
                                        disabled={choosing !== null}
                                        title="Mostrar en tu perfil el apodo y la imagen de esta cuenta"
                                        onClick={() => void showInProfile(provider)}
                                    >
                                        <UserRound size={14} />
                                        {choosing === provider ? "Cambiando..." : "Usar en el perfil"}
                                    </button>
                                )}

                                {account ? (
                                    <button
                                        type="button"
                                        className="panel-button panel-button--danger"
                                        disabled={onlyOne}
                                        title={onlyOne ? "Es tu única cuenta: vincula otra antes de quitarla" : undefined}
                                        onClick={() => setUnlinking(account)}
                                    >
                                        <Unlink size={14} />
                                        Desvincular
                                    </button>
                                ) : (
                                    <a
                                        href={signInUrl(provider)}
                                        className="panel-button"
                                    >
                                        <Link2 size={14} />
                                        Vincular
                                    </a>
                                )}
                            </div>
                        </li>
                    );
                })}
            </ul>

            <ConfirmModal
                open={unlinking !== null}
                title={`Desvincular ${unlinking ? PROVIDER_LABELS[unlinking.provider] : ""}`}
                message={`Dejarás de poder entrar y moderar con la cuenta ${unlinking?.displayName ?? ""}. Puedes volver a vincularla cuando quieras.`}
                confirmText="Desvincular"
                loadingText="Desvinculando..."
                loading={loading}
                onConfirm={() => void unlink()}
                onCancel={() => setUnlinking(null)}
            />
        </section>
    );
}
