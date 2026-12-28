// src/components/Accounts/HomePage.tsx

import { Link } from "react-router";

import { t } from "@wavyn/core/i18n";
import ChannelSections from "@/components/Accounts/ChannelSections";
import LiveSection from "@/components/Accounts/LiveSection";
import UserMenu from "@/components/Accounts/UserMenu";
import { APP_VERSION } from "@/config/app";
import useLiveTargets from "@/hooks/useLiveTargets";
import useProfile from "@/hooks/useProfile";
import type { Profile } from "@/shared/Profile";

export default function HomePage({ initialProfile }: Readonly<{ initialProfile: Profile }>) {
    const [profile] = useProfile(initialProfile);
    const { targets, errors } = useLiveTargets();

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
                    <Link
                        to="/update"
                        className="home-header-version"
                        title={t("moderation.homePage.checkForUpdates")}
                    >
                        v{APP_VERSION}
                    </Link>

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
