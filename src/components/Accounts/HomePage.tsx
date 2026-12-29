// src/components/Accounts/HomePage.tsx

import Tutorial from "@wavyn/core/components/Tutorial/Tutorial";
import VersionBadge from "@wavyn/core/components/Update/VersionBadge";
import useAppUpdate from "@wavyn/core/hooks/useAppUpdate";
import { t } from "@wavyn/core/i18n";
import ChannelSections from "@/components/Accounts/ChannelSections";
import LiveSection from "@/components/Accounts/LiveSection";
import UserMenu from "@/components/Accounts/UserMenu";
import { APP_VERSION } from "@/config/app";
import useLiveTargets from "@/hooks/useLiveTargets";
import useProfile from "@/hooks/useProfile";
import { TUTORIALS } from "@/lib/tutorials";
import type { Profile } from "@/shared/Profile";

export default function HomePage({ initialProfile }: Readonly<{ initialProfile: Profile }>) {
    const [profile] = useProfile(initialProfile);
    const { targets, errors } = useLiveTargets();
    const available = useAppUpdate();

    return (
        <main className="home">
            <header className="home-header">
                <div className="home-header-title">
                    <img
                        src="/Wavyn-Moderation.png"
                        alt=""
                    />
                    <div>
                        <h1>Wavyn - Moderation</h1>
                        <p>{t("moderation.homePage.moderateTheChannelsOfTheStreamers")}</p>
                    </div>
                </div>

                <div className="home-header-actions">
                    <Tutorial
                        tutorial={TUTORIALS.home}
                        ready={targets !== undefined}
                    />

                    <VersionBadge
                        version={APP_VERSION}
                        available={available}
                    />

                    <UserMenu profile={profile} />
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
