// src/components/Moderation/ModerationPage.tsx

import {
    Activity as ActivityIcon,
    Award,
    History,
    MessageSquareText,
    MonitorX,
    Play,
    Radio,
    ShieldAlert,
    ShieldOff,
    SlidersHorizontal,
    Trophy,
    Tv,
    UserCheck,
    Vote
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router";

import SimpleIconComponent from "@wavyn/core/components/Icons/SimpleIconComponent";
import PageHeader from "@wavyn/core/components/Layout/PageHeader";
import { t } from "@wavyn/core/i18n";
import ActivityList from "@/components/Moderation/ActivityList";
import AutoModModule from "@/components/Moderation/AutoModModule";
import BlockedTermsSection from "@wavyn/core/components/Moderation/BlockedTermsSection";
import ChatModesModule from "@/components/Moderation/ChatModesModule";
import HistoryModule, { HistoryFilter } from "@/components/Moderation/HistoryModule";
import LayoutControls from "@/components/Moderation/LayoutControls";
import ModuleGrid, { type Module } from "@/components/Moderation/ModuleGrid";
import { getModuleIds, type ModuleId } from "@/components/Moderation/moduleLayout";
import RewardsModule from "@/components/Moderation/RewardsModule";
import StreamPlayer from "@/components/Moderation/StreamPlayer";
import UnbanRequestsSection from "@wavyn/core/components/Moderation/UnbanRequestsSection";
import ChatView from "@/components/MultiChat/ChatView";
import PollsSection from "@wavyn/core/components/MultiChat/PollsSection";
import PlatformToggles from "@/components/MultiChat/PlatformToggles";
import StreamInfoSection from "@/components/MultiChat/StreamInfoSection";
import { usePinnedMessage } from "@/components/MultiChat/useMultiChatActions";
import useChatScrollPause from "@wavyn/core/hooks/useChatScrollPause";
import type { EnabledPlatforms } from "@/hooks/useEnabledPlatforms";
import useLiveChat, { type ModerationHandler } from "@/hooks/useLiveChat";
import useLiveTargets from "@/hooks/useLiveTargets";
import useModerationLog from "@/hooks/useModerationLog";
import useModuleLayout from "@/hooks/useModuleLayout";
import useProfile from "@/hooks/useProfile";
import useSavedState from "@wavyn/core/hooks/useSavedState";
import useStableCallback from "@wavyn/core/hooks/useStableCallback";
import { isFlags } from "@wavyn/core/lib/savedState";
import { PROVIDER_ICONS, providerStyle, signInUrl } from "@/lib/providers";
import type { AutoModMessage } from "@wavyn/core/shared/AutoModMessage";
import type { ChatMessage } from "@wavyn/core/shared/ChatMessage";
import { PLATFORM_LABELS, Platform } from "@wavyn/core/shared/Platform";
import { isModerationCategory, type ModerationCategory } from "@/shared/ModerationLog";
import { type Channels, MODERATED_PLATFORMS, type ModeratedPlatform, type Profile } from "@/shared/Profile";
import { closeStream, getPlayingStream } from "@/lib/streamPlayer";
import { TUTORIALS } from "@/lib/tutorials";

const ALL_ENABLED: EnabledPlatforms = { [Platform.Twitch]: true, [Platform.Kick]: true, [Platform.YouTube]: true };

const isEnabledPlatforms = isFlags(Object.values(Platform));
/** Vacío: todo el historial. */
const isHistoryCategory = (value: unknown): value is ModerationCategory | "" => value === "" || isModerationCategory(value);

/** Solo Twitch los permite. */
const TWITCH_MODULES: ModuleId[] = ["automod", "modes"];
const NO_MODULES: ModuleId[] = [];
const NO_MESSAGES: AutoModMessage[] = [];

interface Props {
    /** El del canal o el del grupo. */
    name: string;
    channels: Channels;
    initialProfile: Profile;
}

/** Todo lo de un directo en una página: el vídeo, el chat, la actividad, la moderación y las recompensas. */
export default function ModerationPage({ name, channels, initialProfile }: Readonly<Props>) {
    const [profile] = useProfile(initialProfile);
    const platforms = MODERATED_PLATFORMS.filter(platform => channels[platform]);

    const { layout, save: saveLayout, changed, reset } = useModuleLayout(channels.twitch ? NO_MODULES : TWITCH_MODULES);
    /** Al abrir la página, el candado está echado: no se mueve nada sin querer. */
    const [editing, setEditing] = useState(false);

    // Lo elegido con los chats de un canal no vale para el que tiene otros
    const [enabled, setEnabled] = useSavedState(`wavyn.moderate.chats:${platforms.join("-")}`, ALL_ENABLED, isEnabledPlatforms);
    const [category, saveCategory] = useSavedState<ModerationCategory | "">("wavyn.moderate.history", "", isHistoryCategory);
    const log = useModerationLog(channels, category || undefined);
    const rewards = useModerationLog(channels, "rewards");
    const { add: addToLog } = log;
    const { add: addToRewards } = rewards;
    const onModeration = useCallback<ModerationHandler>(
        (entry, complete) => (entry.action === "redemption" ? addToRewards : addToLog)(entry, complete),
        [addToLog, addToRewards]
    );
    const live = useLiveChat(channels, enabled, onModeration);
    const { activity, events } = live;

    // Los mensajes retenidos van en su módulo; si se ha quitado, en el chat.
    const chat = getModuleIds(layout).includes("automod") ? { ...live, heldMessages: NO_MESSAGES } : live;

    /** Kick no avisa de los mensajes borrados: se apuntan los que se borran desde aquí. Twitch sí avisa. */
    function onDeleted({ platform, user, id, fragments }: ChatMessage) {
        if (platform !== Platform.Kick) return;

        log.add(
            {
                id: `delete-${id}`,
                platform,
                action: "delete",
                at: Date.now(),
                moderator: profile.accounts.find(({ provider }) => provider === platform)?.displayName,
                target: user.displayName,
                targetId: user.id,
                detail: fragments?.map(({ text }) => text).join("") || undefined,
                ref: id
            },
            true
        );
    }

    /** Con la cuenta vinculada y su conexión en vigor. */
    const isConnected = (platform: Platform) =>
        channels[platform] !== null &&
        profile.accounts.some(({ provider, needsReconnect }) => provider === platform && !needsReconnect);

    const canPinTwitch = isConnected(Platform.Twitch);
    const pin = usePinnedMessage(canPinTwitch ? (channels.twitch?.id ?? null) : null);
    const scroll = useChatScrollPause(chat.messages, chat.heldMessages, null);

    const { targets, errors } = useLiveTargets();

    /** El directo del canal en esa plataforma, si lo hay. */
    const getStream = (platform: ModeratedPlatform) =>
        targets
            ?.map(target => target.streams[platform])
            .find(stream => stream !== undefined && stream.channel.id === channels[platform]?.id);

    const { pathname } = useLocation();
    const [playing, setPlaying] = useState<ModeratedPlatform | null>(() => {
        // Al volver a la página, el directo que se estaba viendo en la ventana flotante.
        const watching = getPlayingStream();
        if (watching?.path === pathname && platforms.includes(watching.platform)) return watching.platform;

        return platforms.length === 1 ? platforms[0] : null;
    });
    /** El usuario ha cerrado el directo: no vuelve solo. */
    const [closed, setClosed] = useState(false);
    const channel = playing && channels[playing];
    const stream = playing && getStream(playing);

    // Se empieza por la plataforma que esté en directo. Si después termina, no se cambia lo que se está viendo.
    if (!playing && targets) setPlaying(platforms.find(getStream) ?? platforms[0]);

    // El chat cambia de tamaño al mover los módulos: si estaba al final, sigue al final.
    const { chatRef } = scroll;
    const onChatResize = useStableCallback(() => {
        if (!scroll.chatPaused) scroll.scrollToBottom(false);
    });

    useEffect(() => {
        let observer: ResizeObserver | undefined;

        // Los módulos se dibujan después de medir la ventana: hasta entonces no hay chat.
        const frame = requestAnimationFrame(() => {
            if (!chatRef.current) return;

            observer = new ResizeObserver(onChatResize);
            observer.observe(chatRef.current);
        });

        return () => {
            cancelAnimationFrame(frame);
            observer?.disconnect();
        };
    }, [chatRef, onChatResize]);

    const kickLink = channels.kick ? `https://kick.com/popout/${encodeURIComponent(channels.kick.login)}/chat` : null;
    const openLink = (url: string) => window.open(url, "wavyn-platform", "popup,width=460,height=760");

    /** Twitch solo deja hacerlas desde otras aplicaciones al dueño del canal. */
    const pollsProps = (twitch: NonNullable<Channels["twitch"]>) => ({
        extra: { channelId: twitch.id },
        blocked: twitch.own
            ? null
            : {
                  reason: t("moderation.moderationPage.twitchOnlyLetsTheChannelOwner"),
                  link: `https://www.twitch.tv/popout/${encodeURIComponent(twitch.login)}/chat`
              },
        kickLink,
        openLink,
        updateMethod: "PUT" as const,
        reconnect: () => (
            <a
                className="panel-button"
                href={signInUrl(Platform.Twitch)}
            >
                {t("moderation.chatModesModule.reconnectYourAccount")}
            </a>
        )
    });

    const modules: Partial<Record<ModuleId, Module>> = {
        stream: {
            title: t("moderation.moderationPage.stream"),
            icon: Tv,
            actions: (
                <>
                    {platforms.length > 1 && (
                        <fieldset
                            className="moderation-tabs moderation-platforms"
                            aria-label={t("moderation.moderationPage.streamPlatform")}
                        >
                            {platforms.map(platform => (
                                <button
                                    key={platform}
                                    type="button"
                                    style={providerStyle(platform)}
                                    aria-pressed={platform === playing}
                                    title={
                                        getStream(platform)
                                            ? t("moderation.channelSearchInput.live")
                                            : t("moderation.moderationPage.offline")
                                    }
                                    onClick={() => {
                                        setPlaying(platform);
                                        setClosed(false);
                                    }}
                                >
                                    <SimpleIconComponent
                                        icon={PROVIDER_ICONS[platform]}
                                        color="currentColor"
                                        size={14}
                                    />
                                    {PLATFORM_LABELS[platform]}
                                    {getStream(platform) && <span className="moderation-live-dot" />}
                                </button>
                            ))}
                        </fieldset>
                    )}

                    {channel && !closed && (
                        <button
                            type="button"
                            className="panel-button"
                            title={t("moderation.streamWindow.close")}
                            aria-label={t("moderation.streamWindow.close")}
                            onClick={() => {
                                closeStream();
                                setClosed(true);
                            }}
                        >
                            <MonitorX size={14} />
                        </button>
                    )}
                </>
            ),
            content:
                channel &&
                (closed ? (
                    <div className="moderation-closed">
                        <p>{t("moderation.streamWindow.closed")}</p>
                        <button
                            type="button"
                            className="panel-button"
                            onClick={() => setClosed(false)}
                        >
                            <Play size={14} />
                            {t("moderation.streamWindow.watch")}
                        </button>
                    </div>
                ) : (
                    <StreamPlayer
                        platform={playing}
                        channel={channel}
                        path={pathname}
                        // Mientras no se sabe si está en directo, se da por hecho.
                        live={stream !== undefined || targets === undefined || errors.length > 0}
                    />
                ))
        },
        chat: {
            title: "Chat",
            icon: MessageSquareText,
            actions: (
                <>
                    <PlatformToggles
                        platforms={platforms}
                        enabled={enabled}
                        statuses={chat.statuses}
                        onChange={(platform, value) => setEnabled(current => ({ ...current, [platform]: value }))}
                    />
                </>
            ),
            content: (
                <ChatView
                    channels={channels}
                    chat={chat}
                    pin={pin}
                    scroll={scroll}
                    isConnected={isConnected}
                    accounts={profile.accounts}
                    onDeleted={onDeleted}
                />
            )
        },
        activity: {
            title: t("moderation.moderationPage.activity"),
            icon: ActivityIcon,
            content: (
                <div className="moderation-scroll">
                    {events.available?.follows === false && (
                        <p className="moderation-notice">
                            {t("moderation.page.reconnectWhy")}{" "}
                            <a href={signInUrl(Platform.Twitch)}>{t("moderation.reconnectAccount")}</a>.
                        </p>
                    )}

                    {activity.length > 0 ? (
                        <ActivityList items={activity} />
                    ) : (
                        <p className="moderation-empty">{t("moderation.moderationPage.whatHappensOnTheChannelFrom")}</p>
                    )}
                </div>
            )
        },
        rewards: {
            title: t("moderation.moderationPage.rewards"),
            icon: Award,
            content: (
                <div className="moderation-scroll">
                    <RewardsModule
                        channels={channels}
                        log={rewards}
                        twitchRewards={events.available?.rewards}
                    />
                </div>
            )
        },
        info: {
            title: t("moderation.moderationPage.streamInformation"),
            icon: Radio,
            content: (
                <div className="moderation-scroll">
                    <StreamInfoSection channels={channels} />
                </div>
            )
        },
        history: {
            title: t("moderation.moderationPage.history"),
            icon: History,
            actions: (
                <HistoryFilter
                    log={log}
                    onChange={saveCategory}
                />
            ),
            content: (
                <HistoryModule
                    log={log}
                    limited={events.available?.moderation === false}
                />
            )
        },
        ...(channels.twitch && {
            automod: {
                title: live.heldMessages.length > 0 ? `AutoMod (${live.heldMessages.length})` : "AutoMod",
                icon: ShieldAlert,
                content: (
                    <AutoModModule
                        channelId={channels.twitch.id}
                        messages={live.heldMessages}
                        onResolved={live.resolveHeld}
                        error={events.error}
                    />
                )
            },
            unban: {
                title: t("moderation.moderationPage.unbans"),
                icon: UserCheck,
                content: (
                    <div className="moderation-scroll moderation-tools">
                        <UnbanRequestsSection
                            extra={{ channelId: channels.twitch.id }}
                            kickLink={kickLink}
                            openLink={openLink}
                            layout="columns"
                            reconnect={() => (
                                <a
                                    className="panel-button"
                                    href={signInUrl(Platform.Twitch)}
                                >
                                    {t("moderation.chatModesModule.reconnectYourAccount")}
                                </a>
                            )}
                        />
                    </div>
                )
            },
            terms: {
                title: t("blockedTermsSection.blockedTerms"),
                icon: ShieldOff,
                content: (
                    <div className="moderation-scroll moderation-tools">
                        <BlockedTermsSection
                            extra={{ channelId: channels.twitch.id }}
                            kickLink={kickLink}
                            openLink={openLink}
                            layout="columns"
                            reconnect={() => (
                                <a
                                    className="panel-button"
                                    href={signInUrl(Platform.Twitch)}
                                >
                                    {t("moderation.chatModesModule.reconnectYourAccount")}
                                </a>
                            )}
                        />
                    </div>
                )
            },
            polls: {
                title: t("pollsSection.polls"),
                icon: Vote,
                content: (
                    <div className="moderation-scroll">
                        <PollsSection
                            only="poll"
                            {...pollsProps(channels.twitch)}
                        />
                    </div>
                )
            },
            predictions: {
                title: t("pollsSection.predictions"),
                icon: Trophy,
                content: (
                    <div className="moderation-scroll">
                        <PollsSection
                            only="prediction"
                            {...pollsProps(channels.twitch)}
                        />
                    </div>
                )
            },
            modes: {
                title: t("moderation.moderationPage.chatModes"),
                icon: SlidersHorizontal,
                content: (
                    <ChatModesModule
                        channelId={channels.twitch.id}
                        modes={live.modes}
                        onChange={live.changeModes}
                        shield={live.shield}
                        kick={channels.kick}
                    />
                )
            }
        })
    };

    return (
        <main className="panel panel--page moderation-page">
            <div className="panel__page-header">
                <PageHeader
                    title={name}
                    tutorial={TUTORIALS.moderate}
                    subtitle={stream ? [stream.title, stream.category].filter(Boolean).join(" · ") : undefined}
                    actions={
                        <LayoutControls
                            modules={modules}
                            layout={layout}
                            changed={changed}
                            editing={editing}
                            onEditingChange={setEditing}
                            onChange={saveLayout}
                            onReset={reset}
                        />
                    }
                />
            </div>

            <ModuleGrid
                layout={layout}
                editing={editing}
                onChange={saveLayout}
                modules={modules}
            />
        </main>
    );
}
