// src/components/Accounts/AccountsSection.tsx

import { Link2, RotateCw, Unlink, UserRound } from "lucide-react";
import { useState } from "react";

import SimpleIconComponent from "@wavyn/core/components/Icons/SimpleIconComponent";
import { useToast } from "@wavyn/core/toast/ToastContext";
import ConfirmModal from "@wavyn/core/components/ui/ConfirmModal";
import StableLabel from "@wavyn/core/components/ui/StableLabel";
import { apiRequest } from "@wavyn/core/lib/api";
import { t } from "@wavyn/core/i18n";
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
            onChange(await apiRequest<Profile>("/api/profile/display", { method: "PUT", body: { platform: provider } }));
        } catch (error) {
            toast.error({
                title: t("moderation.accountsSection.couldntChangeTheProfileAccount"),
                message: error instanceof Error ? error.message : t("moderation.accountsSection.errorChangingTheProfileAccount")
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
                title: t("moderation.accountsSection.couldntUnlinkTheAccount"),
                message: error instanceof Error ? error.message : t("moderation.accountsSection.errorUnlinkingTheAccount")
            });
        } finally {
            setLoading(false);
            setUnlinking(null);
        }
    }

    const onlyOne = profile.accounts.length === 1;

    return (
        <section
            className="home-pages"
            data-tutorial="accounts"
        >
            <div className="home-pages-header">
                <h2>{t("moderation.accountsSection.linkedAccounts")}</h2>
                <p>{t("moderation.accountsSection.youCanSignInWithAny")}</p>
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
                                    {shown && !onlyOne && (
                                        <span className="account__tag">{t("moderation.accountsSection.onYourProfile")}</span>
                                    )}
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
                                    <span className="account__problem">
                                        {t("moderation.accountsSection.theConnectionIsNoLongerValid")}
                                    </span>
                                )}
                            </div>

                            <div className="account__actions">
                                {account?.needsReconnect && (
                                    <a
                                        href={signInUrl(provider)}
                                        className="panel-button panel-button--primary"
                                    >
                                        <RotateCw size={14} />
                                        {t("moderation.accountsSection.reconnect")}
                                    </a>
                                )}

                                {account && !shown && (
                                    <button
                                        type="button"
                                        className="panel-button"
                                        disabled={choosing !== null}
                                        title={t("moderation.accountsSection.showThisAccountsNameAndImage")}
                                        onClick={() => void showInProfile(provider)}
                                    >
                                        <StableLabel
                                            icon={<UserRound size={14} />}
                                            options={[
                                                t("moderation.accountsSection.useOnProfile"),
                                                t("moderation.accountsSection.changing")
                                            ]}
                                            current={choosing === provider ? 1 : 0}
                                        />
                                    </button>
                                )}

                                {account ? (
                                    <button
                                        type="button"
                                        className="panel-button panel-button--danger"
                                        disabled={onlyOne}
                                        title={onlyOne ? t("moderation.accountsSection.thisIsYourOnlyAccountLink") : undefined}
                                        onClick={() => setUnlinking(account)}
                                    >
                                        <Unlink size={14} />
                                        {t("moderation.accountsSection.unlink")}
                                    </button>
                                ) : (
                                    <a
                                        href={signInUrl(provider)}
                                        className="panel-button"
                                    >
                                        <Link2 size={14} />
                                        {t("moderation.accountsSection.link")}
                                    </a>
                                )}
                            </div>
                        </li>
                    );
                })}
            </ul>

            <ConfirmModal
                open={unlinking !== null}
                title={t("moderation.accountsSection.unlink2", { value: unlinking ? PROVIDER_LABELS[unlinking.provider] : "" })}
                message={t("moderation.accountsSection.youWillNoLongerBeAble", { value: unlinking?.displayName ?? "" })}
                confirmText={t("moderation.accountsSection.unlink")}
                confirmIcon={Unlink}
                loadingText={t("moderation.accountsSection.unlinking")}
                loading={loading}
                onConfirm={() => void unlink()}
                onCancel={() => setUnlinking(null)}
            />
        </section>
    );
}
