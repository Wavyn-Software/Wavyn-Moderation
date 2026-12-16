// src/components/Moderation/ModerationPage.tsx

import { Activity as ActivityIcon, Award, MessageSquareText, Pin, Tv } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import SimpleIconComponent from "@/components/Icons/SimpleIconComponent";
import PageHeader from "@/components/Layout/PageHeader";
import ActivityList from "@/components/Moderation/ActivityList";
import LayoutControls from "@/components/Moderation/LayoutControls";
import ModuleGrid, { type Module } from "@/components/Moderation/ModuleGrid";
import type { ModuleId } from "@/components/Moderation/moduleLayout";
import RewardsModule from "@/components/Moderation/RewardsModule";
import StreamPlayer from "@/components/Moderation/StreamPlayer";
import ChatView from "@/components/MultiChat/ChatView";
import PlatformToggles from "@/components/MultiChat/PlatformToggles";
import { usePinnedMessage } from "@/components/MultiChat/useMultiChatActions";
import useChatScrollPause from "@/hooks/useChatScrollPause";
import type { EnabledPlatforms } from "@/hooks/useEnabledPlatforms";
import useLiveChat from "@/hooks/useLiveChat";
import useLiveTargets from "@/hooks/useLiveTargets";
import useModuleLayout from "@/hooks/useModuleLayout";
import useProfile from "@/hooks/useProfile";
import useStableCallback from "@/hooks/useStableCallback";
import { PROVIDER_ICONS, providerStyle, signInUrl } from "@/lib/providers";
import { PLATFORM_LABELS, Platform } from "@/shared/Platform";
import { type Channels, MODERATED_PLATFORMS, type ModeratedPlatform, type Profile } from "@/shared/Profile";

const ALL_ENABLED: EnabledPlatforms = { [Platform.Twitch]: true, [Platform.Kick]: true, [Platform.YouTube]: true };

interface Props {
    /** El del canal o el del grupo. */
    name: string;
    channels: Channels;
    initialProfile: Profile;
}

/** Todo lo de un directo en una página: el vídeo, el chat, la actividad y las recompensas. */
export default function ModerationPage({ name, channels, initialProfile }: Readonly<Props>) {
    const [profile] = useProfile(initialProfile);
    const platforms = MODERATED_PLATFORMS.filter(platform => channels[platform]);

    const { layout, save: saveLayout, changed, reset } = useModuleLayout();
    /** Al abrir la página, el candado está echado: no se mueve nada sin querer. */
    const [editing, setEditing] = useState(false);

    const [enabled, setEnabled] = useState(ALL_ENABLED);
    const chat = useLiveChat(channels, enabled);
    const { activity, followsAvailable } = chat;

    /** Con la cuenta vinculada y su conexión en vigor. */
    const isConnected = (platform: Platform) =>
        channels[platform] !== null &&
        profile.accounts.some(({ provider, needsReconnect }) => provider === platform && !needsReconnect);

    const canPinTwitch = isConnected(Platform.Twitch);
    const pin = usePinnedMessage(canPinTwitch ? (channels.twitch?.id ?? null) : null);
    const scroll = useChatScrollPause(chat.messages, chat.heldMessages, null);

    const { targets } = useLiveTargets();

    /** El directo del canal en esa plataforma, si lo hay. */
    const getStream = (platform: ModeratedPlatform) =>
        targets
            ?.map(target => target.streams[platform])
            .find(stream => stream !== undefined && stream.channel.id === channels[platform]?.id);

    const [playing, setPlaying] = useState<ModeratedPlatform | null>(platforms.length === 1 ? platforms[0] : null);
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

    const redemptions = useMemo(() => activity.filter(({ kind }) => kind === "redemption"), [activity]);
    const others = useMemo(() => activity.filter(({ kind }) => kind !== "redemption"), [activity]);

    const modules: Record<ModuleId, Module> = {
        stream: {
            title: "Directo",
            icon: Tv,
            actions: platforms.length > 1 && (
                <fieldset
                    className="moderation-tabs moderation-platforms"
                    aria-label="Plataforma del directo"
                >
                    {platforms.map(platform => (
                        <button
                            key={platform}
                            type="button"
                            style={providerStyle(platform)}
                            aria-pressed={platform === playing}
                            title={getStream(platform) ? "En directo" : "Sin directo"}
                            onClick={() => setPlaying(platform)}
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
            ),
            content: channel && (
                <StreamPlayer
                    platform={playing}
                    channel={channel}
                />
            )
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

                    {canPinTwitch && (
                        <button
                            type="button"
                            className="panel-button"
                            title="Enviar un mensaje nuevo al chat de Twitch y fijarlo"
                            aria-label="Fijar un mensaje nuevo"
                            onClick={() => pin.setPinModal({})}
                        >
                            <Pin size={14} />
                        </button>
                    )}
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
                />
            )
        },
        activity: {
            title: "Actividad",
            icon: ActivityIcon,
            content: (
                <div className="moderation-scroll">
                    {channels.twitch && !followsAvailable && (
                        <p className="moderation-notice">
                            Para ver los nuevos seguidores de Twitch,{" "}
                            <a href={signInUrl(Platform.Twitch)}>vuelve a conectar tu cuenta</a>.
                        </p>
                    )}

                    {others.length > 0 ? (
                        <ActivityList items={others} />
                    ) : (
                        <p className="moderation-empty">Aquí aparecerá lo que pase en el canal desde ahora.</p>
                    )}
                </div>
            )
        },
        rewards: {
            title: "Recompensas",
            icon: Award,
            content: (
                <div className="moderation-scroll">
                    <RewardsModule
                        channels={channels}
                        redemptions={redemptions}
                    />
                </div>
            )
        }
    };

    return (
        <main className="panel panel--page moderation-page">
            <div className="panel__page-header">
                <PageHeader
                    title={name}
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
