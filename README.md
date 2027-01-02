<div align="center">

<a href="README.md"><img src="docs/readme/flags/en-active.svg" height="28" alt="English"></a> <a href="docs/readme/README.es.md"><img src="docs/readme/flags/es.svg" height="28" alt="Español"></a>

<img src="public/icon.png" alt="Wavyn - Moderation logo" width="112">

# Wavyn - Moderation

Moderate the Twitch, Kick and YouTube channels of other streamers from a single window.

[![version](https://img.shields.io/badge/version-0.10.0-blue?style=for-the-badge&logo=github)](https://bcknd.xtomanuel.dev/wavyn-moderation/download)
[![License: GPL-3.0](https://img.shields.io/badge/license-GPL--3.0-green?style=for-the-badge)](LICENSE)

[![Download for Windows](https://img.shields.io/badge/Download_for_Windows-3978f6?style=for-the-badge&logo=data:image/svg%2bxml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCAyNCAyNCcgZmlsbD0nI2ZmZic%2BPHBhdGggZD0nTTAgMGgxMXYxMUgwek0xMyAwaDExdjExSDEzek0wIDEzaDExdjExSDB6TTEzIDEzaDExdjExSDEzeicvPjwvc3ZnPg%3D%3D&logoColor=white)](https://bcknd.xtomanuel.dev/wavyn-moderation/download)
[![Changes in each version](https://img.shields.io/badge/Changes_in_each_version-30363d?style=for-the-badge&logo=keepachangelog&logoColor=white)](https://github.com/Wavyn-Software/Wavyn-Moderation/releases)
[![Report a problem](https://img.shields.io/badge/Report_a_problem-c93c37?style=for-the-badge&logo=github&logoColor=white)](https://github.com/Wavyn-Software/Wavyn-Moderation/issues)

</div>

## What it does

-   **Your channels at a glance**: the home page shows the ones you moderate and which of them are live.
-   **The whole stream in one window**: the video, chat, activity, history, AutoMod, chat modes and rewards, in modules you can
  move, resize and remove.
-   **The stream follows you**: when you go to another page of the app, the video stays in a small window you can move, until you
  close it or open another one.
-   **Several platforms at once**: the Multi Chat brings the chats together, and a group joins the channels of the same person.
-   **Shared history**: every moderator of the channel sees who did what, for 90 days.
-   **User card**: click a name in the chat to see their bans and timeouts, what they have written and since when they follow the
  channel.

Are you the streamer? Your app is [Wavyn - APP](https://github.com/Wavyn-Software/Wavyn-APP).

## Getting started

1. [Download the installer](https://bcknd.xtomanuel.dev/wavyn-moderation/download) and open it.
2. Sign in with Twitch, Kick or YouTube. You add the other accounts from your profile.
3. Choose a channel. The Twitch ones appear by themselves; the Kick ones are added once, with the search box in your profile.

To rearrange the modules of a channel, open the padlock in the top bar and drag them by their title.

## What each platform allows

| Action | Twitch | Kick | YouTube |
| --- | --- | --- | --- |
| Read the chat | Yes | Yes | Only your own channel |
| Write | Yes | Yes | No |
| Reply | Yes | Yes | Mention |
| Delete messages | Yes | Yes | Yes |
| Ban and time out | Yes | Yes | No |
| Warn, AutoMod and pin | Yes | No | No |
| Chat modes | Yes | No | No |
| New followers | Yes | Yes | No |
| Subscriptions, gifts, raids, bits and announcements | Yes | No | No |
| Ad break (only on your own channel) | Yes | Yes, 7 to 90 s | No |

These are limits of the API of each platform. Some more details:

-   **Activity**: it starts when you open the page; earlier events are not shown.
-   **History**: on Twitch it records every action. On Kick, the bans, the timeouts and the messages deleted from here. It is for
  reference, not proof.
-   **Rewards**: they can't be accepted or rejected from here, because only the owner of the channel can do it. The Twitch or Kick
  queue opens in a window. On other people's Twitch channels you only see the ones with a message, without the name of the reward.
-   **Kick**: searching for channels, checking whether you are a moderator and the user card use the API of its website, which is
  not documented. If it doesn't answer, you may not be able to add a channel.
-   **YouTube**: the chat is checked every 10 seconds, and the daily quota is shared by all users: about five and a half hours of
  chat a day. It isn't checked while the tab is hidden or the chat is off.

## Your data

Your profile, channels, groups, settings and the tokens of your accounts are stored on your PC, in
`%APPDATA%\Wavyn-Moderation`. They are not synced between computers.

The app also uses the Wavyn server, whose code is not public, to sign in, renew the tokens, receive the
Kick chat, share the history and look for updates. The streamer's Wavyn - APP sends the history too, unless they turn it off, so
nothing is lost when no moderators are connected.

If the app fails, it sends the error to [Sentry](https://sentry.io/), with its version and the Windows version, so it can be
fixed.
You can turn this off when installing it or in the settings.

## Code signing policy

The installers are not signed yet, so Windows may show a warning when you open them. We are preparing it: free code signing
provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org).

- Only what [GitHub Actions](.github/workflows/installer.yml) builds from the code of this repository is signed.
- Committers and reviewers: [members of Wavyn Software](https://github.com/orgs/Wavyn-Software/people).
- Approvers: [owners of Wavyn Software](https://github.com/orgs/Wavyn-Software/people?query=role%3Aowner). They approve each
  version by hand.
- Privacy: what the app stores and sends is in [Your data](#your-data).

## Development

You need Windows, [Node.js](https://nodejs.org/), [pnpm](https://pnpm.io/), [Rust](https://rustup.rs/) and the Visual Studio
Build Tools.

```bash
git clone -b dev https://github.com/Wavyn-Software/Wavyn-Moderation.git
cd Wavyn-Moderation
pnpm install
pnpm desktop:dev
```

`pnpm desktop:dev` opens the app at `http://localhost:5190` without installing it. The interface reloads when you change it,
and the Rust part is rebuilt automatically.

| Command | What it does |
| --- | --- |
| `pnpm typecheck` | Checks the types of the interface. |
| `pnpm build` | Builds the interface in `build/client`. |
| `cargo test` (in `desktop/`) | Runs the tests of the desktop app. |
| `pnpm desktop:package` | Creates the installer in `release/`. It needs NSIS: `winget install NSIS.NSIS`. |

Set the `WAVYN_BACKEND_URL` variable to use another server instead of the public one.

### How it is built

| Folder | Contents |
| --- | --- |
| `src/` | The interface: a React Router SPA. |
| `desktop/` | The app, in Rust: the window, the tray icon and the updates. |
| `desktop/src/server/` | The server, inside the same exe: the API (`/api`, port 5190), the accounts, the SQLite database and one module per platform. |
| `installer/` | The NSIS installer. |

The Twitch chat is read over IRC, and the rest of its events over EventSub. Kick messages reach the Wavyn server by webhook, and
it forwards them to the app.

The components shared with the other apps are in [Wavyn - Core](https://github.com/Wavyn-Software/Wavyn-Core).

## Contributing

Bugs and ideas go in the [issues](https://github.com/Wavyn-Software/Wavyn-Moderation/issues), in English or Spanish. To change
the code, open a pull request to `dev` once `pnpm typecheck` and `pnpm build` pass; if you touch `desktop/`, also `cargo fmt`,
`cargo clippy` and `cargo test`.

<details>
<summary>Publishing a version (maintainers)</summary>

Each push to `dev` raises the version with GitHub Actions, based on the commit messages, and creates the tag and the release.
With `[skip ci]` in the message it doesn't.

| Commit message | Version |
| --- | --- |
| `feat!`, `fix!`, `BREAKING CHANGE`, `major:` | MAJOR |
| `feat:`, `feature:`, `add:`, `new:` (also with a scope: `feat(chat):`) | MINOR |
| Any other | PATCH |

The changelog comes out in every language: Spanish from the subject of the commit, and English from a line at the end of the
message:

```text
feat(chat): emotes de 7TV en el Multi Chat

Changelog-en: feat(chat): 7TV emotes in the Multi Chat
```

`pnpm desktop:dist` merges `dev` into `main`, creates the installer, uploads it and notifies the open apps. It uses these
variables from `.env`: `WAVYN_APP_GITHUB_TOKEN`, `WAVYN_APP_SFTP_*`, `WAVYN_MODERATION_SFTP_DIRECTORY`, `REDIS_WS_URL` and
`REDIS_TOKEN`.

</details>

## Use of AI

The initial code of Wavyn was written by hand. Since then, it has been refactored, improved and optimized using AI.

## License

[GPL-3.0](LICENSE). The Wavyn name and logo, and the images and trademarks of other platforms (Twitch bits and Kick badges, for
example), are not included: they belong to their owners.
