// src/routes.ts

import { index, prefix, type RouteConfig, route } from "@react-router/dev/routes";

export default [
    index("./routes/home.tsx"),
    route("panel", "./routes/panel.tsx"),
    route("profile", "./routes/profile.tsx"),
    route("moderate/:id", "./routes/moderate.tsx"),

    ...prefix("api", [
        route("me", "./routes/api/me.ts"),
        route("accounts/:provider", "./routes/api/account.ts"),
        route("channels", "./routes/api/channels.ts"),
        route("groups", "./routes/api/groups.ts"),
        route("live", "./routes/api/live.ts"),
        route("viewer", "./routes/api/viewer.ts"),
        route("moderation", "./routes/api/moderation.ts"),
        route("moderation/log", "./routes/api/moderation-log.ts"),
        route("chat/send", "./routes/api/chat-send.ts"),
        route("chat/command", "./routes/api/chat-command.ts"),
        route("stream-info", "./routes/api/stream-info.ts"),
        route("stream-info/categories", "./routes/api/stream-info/categories.ts"),
        route("kick/chat", "./routes/api/kick-chat.ts"),
        route("kick/search", "./routes/api/kick-search.ts"),
        route("kick/rewards", "./routes/api/kick/rewards.ts"),

        ...prefix("auth", [
            route(":provider/start", "./routes/api/auth/start.ts"),
            route("callback/:provider", "./routes/api/auth/callback.ts"),
            route("signout", "./routes/api/auth/signout.ts")
        ]),

        ...prefix("twitch", [
            route("badges", "./routes/api/twitch/badges.ts"),
            route("channels", "./routes/api/twitch/channels.ts"),
            route("chat-modes", "./routes/api/twitch/chat-modes.ts"),
            route("events", "./routes/api/twitch/events.ts"),
            route("pin", "./routes/api/twitch/pin.ts"),
            route("polls", "./routes/api/twitch/polls.ts"),
            route("unban-requests", "./routes/api/twitch/unban-requests.ts"),
            route("blocked-terms", "./routes/api/twitch/blocked-terms.ts"),
            route("users", "./routes/api/twitch/users.ts")
        ]),

        ...prefix("youtube", [route("chat", "./routes/api/youtube/chat.ts"), route("live", "./routes/api/youtube/live.ts")])
    ])
] satisfies RouteConfig;
