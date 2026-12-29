//! The server of the app, in this process: the database (the accounts connected, the settings, the channels, the groups
//! and the history of moderation), the API (/api, in the router of web.rs) and the updates.

use crate::i18n::tr;

pub mod accounts;
pub mod api;
pub mod auth;
pub mod backend;
pub mod commands;
pub mod db;
pub mod kick;
pub mod live;
pub mod platform;
pub mod routes;
pub mod settings;
pub mod store;
pub mod twitch;
pub mod update;
pub mod youtube;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, OnceLock};
use std::time::Duration;

pub const TWITCH: &str = "twitch";
pub const KICK: &str = "kick";
pub const YOUTUBE: &str = "youtube";
pub const PLATFORMS: [&str; 3] = [TWITCH, KICK, YOUTUBE];

/// The API of Wavyn (server-backend): updates, OAuth, the chat of Kick and, once, the profile kept there until 0.2.34. `WAVYN_BACKEND_URL` changes it in
/// development (the local backend, http://localhost:5200).
pub static BACKEND: LazyLock<String> = LazyLock::new(|| {
    std::env::var("WAVYN_BACKEND_URL")
        .ok()
        .filter(|url| !url.is_empty())
        .map(|url| url.trim_end_matches('/').to_string())
        .unwrap_or_else(|| "https://bcknd.xtomanuel.dev".into())
});

/// The platform of the list with that name (its `&'static str`).
pub fn platform_of(name: &str) -> Option<&'static str> {
    PLATFORMS.into_iter().find(|platform| *platform == name)
}

/// The visible name of a platform.
pub fn label(platform: &str) -> &'static str {
    match platform {
        TWITCH => "Twitch",
        KICK => "Kick",
        YOUTUBE => "YouTube",
        _ => tr!("moderation.desktop.mod.thePlatform"),
    }
}

/// The folders of the data (%APPDATA%\Wavyn-Moderation).
pub mod paths {
    use std::path::PathBuf;

    pub fn main() -> PathBuf {
        let appdata = std::env::var_os("APPDATA").unwrap_or_else(|| ".".into());
        PathBuf::from(appdata).join("Wavyn-Moderation")
    }

    pub fn database() -> PathBuf {
        main().join("Database")
    }

    pub fn create() {
        let _ = std::fs::create_dir_all(database());
    }
}

/// An error with a message for the user and the HTTP status the API answers with it.
#[derive(Debug)]
pub struct UserError {
    pub status: u16,
    pub message: String,
}

impl std::fmt::Display for UserError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for UserError {}

/// The status and the message of an error for the API: the ones of a `UserError`, or 500 with a generic message.
pub fn error_parts(error: &anyhow::Error) -> (u16, String) {
    match error.downcast_ref::<UserError>() {
        Some(e) => (e.status, e.message.clone()),
        None => (
            500,
            tr!("moderation.desktop.mod.anUnexpectedErrorHasOccurredTryAgain").into(),
        ),
    }
}

pub fn user_error(status: u16, message: impl Into<String>) -> anyhow::Error {
    anyhow::Error::new(UserError {
        status,
        message: message.into(),
    })
}

/// The HTTP client of the server (Twitch, Kick, YouTube, the backend...).
pub fn http() -> &'static reqwest::Client {
    static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
        reqwest::Client::builder()
            .user_agent(concat!("Wavyn-Moderation/", env!("WAVYN_VERSION")))
            .connect_timeout(Duration::from_secs(15))
            .build()
            .expect("http client")
    });
    &CLIENT
}

/// What the server asks of the desktop app: applying the auto-start setting and running the downloaded installer.
pub trait Host: Send + Sync {
    /// The texts outside the page (the menu of the tray) are in another language.
    fn language_changed(&self);
    fn apply_auto_start(&self, enabled: bool);
    /// The new version, if there is one: the page says so.
    fn available_version(&self) -> Option<String>;
    fn install_update(&self, installer: &Path, version: Option<&str>) -> anyhow::Result<()>;
}

static HOST: OnceLock<Box<dyn Host>> = OnceLock::new();

pub fn host() -> Option<&'static dyn Host> {
    HOST.get().map(|host| host.as_ref())
}

// ── The application ──────────────────────────────────────────────────────────────────────────────────────────────────

static STARTED: AtomicBool = AtomicBool::new(false);

/// The database and the defaults, before anything else.
pub fn bootstrap(host: Box<dyn Host>) -> anyhow::Result<()> {
    let _ = HOST.set(host);
    paths::create();
    db::init()?;
    settings::initialize_defaults()?;
    settings::set_logged(settings::LANGUAGE, crate::i18n::language());
    Ok(())
}

/// Starts what runs in the background.
pub async fn initialize() -> anyhow::Result<()> {
    if STARTED.swap(true, Ordering::SeqCst) {
        return Ok(());
    }
    tracing::info!("Aplicación iniciada.");
    Ok(())
}

pub async fn shutdown() {
    if !STARTED.swap(false, Ordering::SeqCst) {
        return;
    }
    db::close();
    tracing::info!("Aplicación detenida.");
}

/// Closes and starts again what runs in the background (the menu of the tray).
pub async fn restart() -> anyhow::Result<()> {
    tracing::info!("Reiniciando aplicación...");
    STARTED.store(false, Ordering::SeqCst);
    initialize().await
}

/// Installs the downloaded update (`version`, the one the page shows): the desktop app closes everything and its
/// updater runs the installer.
pub fn install_update(version: Option<&str>) -> anyhow::Result<PathBuf> {
    let installer = update::installer_path()
        .ok_or_else(|| anyhow::anyhow!(tr!("desktop.mod.thereIsNoInstallerReady")))?;
    update::mark_installing()?;
    if let Some(host) = host()
        && let Err(e) = host.install_update(&installer, version)
    {
        update::installing_failed();
        return Err(e);
    }
    Ok(installer)
}
