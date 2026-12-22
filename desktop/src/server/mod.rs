//! The server of the app, in this process: the database (the accounts connected and the settings), the API (/api, in
//! the router of web.rs) and the updates. What the moderators share (profile, groups, history) is in server-backend.

pub mod api;
pub mod db;
pub mod settings;
pub mod update;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, OnceLock};
use std::time::Duration;

pub const TWITCH: &str = "twitch";
pub const KICK: &str = "kick";
pub const YOUTUBE: &str = "youtube";
pub const PLATFORMS: [&str; 3] = [TWITCH, KICK, YOUTUBE];

/// The API of Wavyn (server-backend): updates, OAuth and what the moderators share. `WAVYN_BACKEND_URL` changes it in
/// development (the local backend, http://localhost:5200).
pub static BACKEND: LazyLock<String> = LazyLock::new(|| {
    std::env::var("WAVYN_BACKEND_URL")
        .ok()
        .filter(|url| !url.is_empty())
        .map(|url| url.trim_end_matches('/').to_string())
        .unwrap_or_else(|| "https://bcknd.xtomanuel.dev".into())
});

pub fn is_platform(platform: &str) -> bool {
    PLATFORMS.contains(&platform)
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
    fn apply_auto_start(&self, enabled: bool);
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
        .ok_or_else(|| anyhow::anyhow!("No hay ningún instalador preparado."))?;
    update::mark_installing()?;
    if let Some(host) = host()
        && let Err(e) = host.install_update(&installer, version)
    {
        update::installing_failed();
        return Err(e);
    }
    Ok(installer)
}
