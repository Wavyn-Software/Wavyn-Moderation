// src/components/Accounts/ProfilePage.tsx

import { useEffect } from "react";
import { useNavigate } from "react-router";

import { t } from "@wavyn/core/i18n";
import AccountsSection from "@/components/Accounts/AccountsSection";
import ChannelList from "@/components/Accounts/ChannelList";
import GroupsSection from "@/components/Accounts/GroupsSection";
import PageHeader from "@wavyn/core/components/Layout/PageHeader";
import { useToast } from "@wavyn/core/toast/ToastContext";
import useProfile from "@/hooks/useProfile";
import type { LinkNotice } from "@/shared/linkNotice";
import { MODERATED_PLATFORMS, type Profile } from "@/shared/Profile";
import { TUTORIALS } from "@/lib/tutorials";

interface Props {
    initialProfile: Profile;
    notice: LinkNotice | null;
}

/** Las cuentas vinculadas, los canales que moderan y los grupos de canales. */
export default function ProfilePage({ initialProfile, notice }: Readonly<Props>) {
    const { showToast } = useToast();
    const navigate = useNavigate();

    const [profile, setProfile] = useProfile(initialProfile);

    useEffect(() => {
        if (!notice) return;

        showToast(notice.type, { id: "link", title: notice.title, message: notice.message, duration: 7000 });
        // Para que el aviso no vuelva a salir al recargar.
        void navigate("/profile", { replace: true });
    }, [notice, showToast, navigate]);

    return (
        <main className="home">
            <PageHeader
                title={t("moderation.profilePage.profile")}
                subtitle={profile.name}
                tutorial={TUTORIALS.profile}
            />

            <AccountsSection
                profile={profile}
                onChange={setProfile}
            />

            <section
                className="home-pages"
                data-tutorial="channels"
            >
                <div className="home-pages-header">
                    <h2>{t("moderation.profilePage.channelsYouModerate")}</h2>
                    <p>{t("moderation.profilePage.theChatThatOpensForEach")}</p>
                </div>

                <ChannelList
                    profile={profile}
                    onChange={setProfile}
                    platforms={MODERATED_PLATFORMS}
                    selectable={false}
                />
            </section>

            <GroupsSection
                profile={profile}
                onChange={setProfile}
            />
        </main>
    );
}
