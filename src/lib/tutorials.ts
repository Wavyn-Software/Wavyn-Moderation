// src/lib/tutorials.ts

import type { TutorialDefinition } from "@wavyn/core/components/Tutorial/steps";

/** El tutorial de cada página: qué señala cada paso y, si no está en la página, qué captura enseña. */
export const TUTORIALS = {
    home: {
        id: "moderation.home",
        steps: [
            {
                title: "moderation.tutorial.home.welcome",
                text: "moderation.tutorial.home.welcomeText"
            },
            {
                title: "moderation.tutorial.home.live",
                text: "moderation.tutorial.home.liveText",
                target: ".live-grid",
                image: "live"
            },
            {
                title: "moderation.tutorial.home.channels",
                text: "moderation.tutorial.home.channelsText",
                target: ".channel-sections"
            },
            {
                title: "moderation.tutorial.home.menu",
                text: "moderation.tutorial.home.menuText",
                target: ".home-user"
            }
        ]
    },
    moderate: {
        id: "moderation.moderate",
        steps: [
            {
                title: "moderation.tutorial.moderate.modules",
                text: "moderation.tutorial.moderate.modulesText",
                target: ".moderation-modules"
            },
            {
                title: "moderation.tutorial.moderate.chat",
                text: "moderation.tutorial.moderate.chatText",
                target: ".moderation-module--chat"
            },
            {
                title: "moderation.tutorial.moderate.tabs",
                text: "moderation.tutorial.moderate.tabsText",
                target: ".moderation-module__tabs"
            },
            {
                title: "moderation.tutorial.moderate.lock",
                text: "moderation.tutorial.moderate.lockText",
                target: ".moderation-lock"
            }
        ]
    },
    chat: {
        id: "moderation.chat",
        steps: [
            {
                title: "moderation.tutorial.chat.platforms",
                text: "moderation.tutorial.chat.platformsText",
                target: ".chat-platform"
            },
            {
                title: "moderation.tutorial.chat.header",
                text: "moderation.tutorial.chat.headerText",
                target: ".panel__page-header .page-header__actions"
            },
            {
                title: "moderation.tutorial.chat.messages",
                text: "moderation.tutorial.chat.messagesText",
                target: ".multi-chat-panel__message",
                image: "chat"
            },
            {
                title: "moderation.tutorial.chat.composer",
                text: "moderation.tutorial.chat.composerText",
                target: ".multi-chat-panel__composer"
            }
        ]
    },
    profile: {
        id: "moderation.profile",
        steps: [
            {
                title: "moderation.tutorial.profile.accounts",
                text: "moderation.tutorial.profile.accountsText",
                target: '[data-tutorial="accounts"]'
            },
            {
                title: "moderation.tutorial.profile.channels",
                text: "moderation.tutorial.profile.channelsText",
                target: '[data-tutorial="channels"]'
            },
            {
                title: "moderation.tutorial.profile.groups",
                text: "moderation.tutorial.profile.groupsText",
                target: "#grupos"
            }
        ]
    },
    settings: {
        id: "moderation.settings",
        steps: [
            {
                title: "moderation.tutorial.settings.app",
                text: "moderation.tutorial.settings.appText",
                target: '[data-tutorial="settings"]'
            },
            {
                title: "moderation.tutorial.settings.version",
                text: "moderation.tutorial.settings.versionText",
                target: '[data-tutorial="version"]'
            }
        ]
    }
} satisfies Record<string, TutorialDefinition>;
