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
        route("moderation", "./routes/api/moderation.ts"),
        route("chat/send", "./routes/api/chat-send.ts"),
        route("kick/chat", "./routes/api/kick-chat.ts"),
        route("kick/search", "./routes/api/kick-search.ts"),

        ...prefix("auth", [
            route(":provider/start", "./routes/api/auth/start.ts"),
            route("callback/:provider", "./routes/api/auth/callback.ts"),
            route("signout", "./routes/api/auth/signout.ts")
        ]),

        ...prefix("twitch", [
            route("automod", "./routes/api/twitch/automod.ts"),
            route("badges", "./routes/api/twitch/badges.ts"),
            route("channels", "./routes/api/twitch/channels.ts"),
            route("pin", "./routes/api/twitch/pin.ts"),
            route("users", "./routes/api/twitch/users.ts")
        ]),

        ...prefix("youtube", [route("chat", "./routes/api/youtube/chat.ts"), route("live", "./routes/api/youtube/live.ts")])
    ])
] satisfies RouteConfig;
