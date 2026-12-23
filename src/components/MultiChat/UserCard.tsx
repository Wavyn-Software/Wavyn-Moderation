// src/components/MultiChat/UserCard.tsx

import { AlertTriangle, Ban, CalendarDays, Clock, ExternalLink, Heart, type LucideIcon, Star, X } from "lucide-react";
import { type ReactNode, useEffect } from "react";

import PlatformBadge from "@/components/MultiChat/PlatformBadge";
import { getAuthorColor } from "@wavyn/core/lib/colors";
import { describeSanction, type Sanction, timeSince } from "@/lib/chat/userCard";
import { type ModerationAction } from "@/services/ChatModerationService";
import type { ChatMessage } from "@wavyn/core/shared/ChatMessage";
import { Platform } from "@wavyn/core/shared/Platform";
import type { UserMessage, ViewerInfo } from "@/shared/Viewer";

const PANEL_BACKGROUND = "#0f141c";

type UserAction = Exclude<ModerationAction, "deleteMessage">;

const ACTIONS: Record<UserAction, { icon: LucideIcon; label: string }> = {
    warn: { icon: AlertTriangle, label: "Advertir" },
    timeout: { icon: Clock, label: "Timeout" },
    ban: { icon: Ban, label: "Banear" }
};

const PROFILE_URLS: Record<Platform, (user: ChatMessage["user"]) => string> = {
    [Platform.Twitch]: ({ username }) => `https://www.twitch.tv/${encodeURIComponent(username)}`,
    [Platform.Kick]: ({ username }) => `https://kick.com/${encodeURIComponent(username)}`,
    [Platform.YouTube]: ({ id }) => `https://www.youtube.com/channel/${encodeURIComponent(id)}`
};

const formatDate = (at: number) => new Date(at).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });

const formatMoment = (at: number) =>
    new Date(at).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function Fact({ icon: Icon, label, children }: Readonly<{ icon: LucideIcon; label: string; children: ReactNode }>) {
    return (
        <li>
            <Icon size={14} />
            <span>{label}</span>
            <div>{children}</div>
        </li>
    );
}

/** Una fecha con el tiempo que ha pasado. */
const Since = ({ at }: Readonly<{ at: number }>) => (
    <>
        {formatDate(at)} <small>({timeSince(at)})</small>
    </>
);

interface Props {
    /** El mensaje en el que se ha pulsado. */
    message: ChatMessage;
    /** Null mientras se cargan. */
    info: ViewerInfo | null;
    /** Null mientras se cargan. */
    sanctions: Sanction[] | null;
    messages: UserMessage[];
    /** Lo que se puede hacer con el usuario. */
    actions: UserAction[];
    onAction: (action: UserAction) => void;
    /** El aviso para volver a conectar la cuenta, si le falta el permiso para saber si sigue el canal. */
    reconnect?: ReactNode;
    onClose: () => void;
}

/** La ficha de un usuario del chat: quién es, desde cuándo sigue el canal, sus sanciones y lo que ha escrito. */
export default function UserCard({ message, info, sanctions, messages, actions, onAction, reconnect, onClose }: Readonly<Props>) {
    const { platform, user, badges } = message;
    const avatar = info?.avatarUrl ?? user.profileImageUrl;

    useEffect(() => {
        const onKeyDown = ({ key }: KeyboardEvent) => {
            if (key === "Escape") onClose();
        };

        window.addEventListener("keydown", onKeyDown);

        return () => window.removeEventListener("keydown", onKeyDown);
    }, [onClose]);

    return (
        <div
            className="user-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="user-card-title"
            onMouseDown={event => {
                if (event.target === event.currentTarget) onClose();
            }}
        >
            <div className="user-card__content">
                <header className="user-card__header">
                    {avatar ? (
                        <img
                            src={avatar}
                            alt=""
                        />
                    ) : (
                        <span className="user-card__initial">{user.displayName.charAt(0).toUpperCase()}</span>
                    )}

                    <div className="user-card__name">
                        <h2
                            id="user-card-title"
                            style={{ color: getAuthorColor(user.color ?? "#000000", PANEL_BACKGROUND) }}
                        >
                            {user.displayName}
                        </h2>

                        <div>
                            <PlatformBadge platform={platform} />

                            {badges?.map(
                                ({ id, imageUrl }) =>
                                    imageUrl && (
                                        <img
                                            key={id}
                                            src={imageUrl}
                                            alt=""
                                        />
                                    )
                            )}

                            <a
                                href={PROFILE_URLS[platform](user)}
                                target="_blank"
                                rel="noopener noreferrer"
                            >
                                Ver perfil <ExternalLink size={11} />
                            </a>
                        </div>
                    </div>

                    <button
                        type="button"
                        aria-label="Cerrar"
                        onClick={onClose}
                    >
                        <X size={18} />
                    </button>
                </header>

                <div className="user-card__body">
                    {platform !== Platform.YouTube && (
                        <ul className="user-card__facts">
                            <Fact
                                icon={Heart}
                                label="Sigue el canal"
                            >
                                {!info ? (
                                    "Cargando…"
                                ) : info.followedAt ? (
                                    <Since at={info.followedAt} />
                                ) : info.followedAt === null ? (
                                    "No"
                                ) : (
                                    (reconnect ?? "No disponible")
                                )}
                            </Fact>

                            {info?.createdAt && (
                                <Fact
                                    icon={CalendarDays}
                                    label="Cuenta creada"
                                >
                                    <Since at={info.createdAt} />
                                </Fact>
                            )}

                            {info?.subscribedMonths ? (
                                <Fact
                                    icon={Star}
                                    label="Suscripción"
                                >
                                    {info.subscribedMonths} {info.subscribedMonths === 1 ? "mes" : "meses"}
                                </Fact>
                            ) : null}
                        </ul>
                    )}

                    {platform !== Platform.YouTube && (
                        <section>
                            <h3>Sanciones{sanctions && sanctions.length > 0 && ` (${sanctions.length})`}</h3>

                            {sanctions && sanctions.length > 0 ? (
                                <ul className="user-card__list">
                                    {sanctions.map(sanction => (
                                        <li
                                            key={sanction.id}
                                            className={`user-card__sanction user-card__sanction--${sanction.action}`}
                                        >
                                            <time>{formatMoment(sanction.at)}</time>
                                            <span>
                                                {describeSanction(sanction)}
                                                {sanction.detail && <small>{sanction.detail}</small>}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <p>{sanctions ? "Ninguna guardada en Wavyn." : "Cargando…"}</p>
                            )}
                        </section>
                    )}

                    <section>
                        <h3>Mensajes{messages.length > 0 && ` (${messages.length})`}</h3>

                        {messages.length > 0 ? (
                            <ul className="user-card__list">
                                {messages.map(({ id, at, text, deleted }) => (
                                    <li
                                        key={id}
                                        className={deleted ? "user-card__deleted" : undefined}
                                        title={deleted ? "Borrado del chat" : undefined}
                                    >
                                        <time>
                                            {new Date(at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}
                                        </time>
                                        <span>{text}</span>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p>No ha escrito nada desde que se abrió el chat.</p>
                        )}
                    </section>
                </div>

                {actions.length > 0 && (
                    <footer className="user-card__footer">
                        {actions.map(action => {
                            const { icon: Icon, label } = ACTIONS[action];

                            return (
                                <button
                                    key={action}
                                    type="button"
                                    className={action === "ban" ? "user-card__ban" : undefined}
                                    onClick={() => onAction(action)}
                                >
                                    <Icon size={14} />
                                    {label}
                                </button>
                            );
                        })}
                    </footer>
                )}
            </div>
        </div>
    );
}
