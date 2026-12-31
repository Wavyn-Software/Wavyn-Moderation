//! The download of an update: the installer of the backend to %TEMP%\Wavyn-Moderation-update\Wavyn-Moderation-update.exe, with
//! its progress for the page; the desktop app installs it (only that file, updater.rs).

use crate::i18n::tr;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use serde_json::{Value, json};
use tokio::io::AsyncWriteExt;

use super::{BACKEND, http};

const STALLED: Duration = Duration::from_secs(60);

#[derive(Clone, Default)]
struct State {
    status: &'static str,
    progress: f64,
    downloaded: u64,
    total: u64,
    installer: Option<PathBuf>,
    error: Option<String>,
    /// The version asked for, if it is known.
    version: Option<String>,
}

static STATE: Mutex<State> = Mutex::new(State {
    status: "idle",
    progress: 0.0,
    downloaded: 0,
    total: 0,
    installer: None,
    error: None,
    version: None,
});

pub fn get() -> Value {
    let state = STATE.lock().unwrap().clone();
    let mut value = json!({
        "status": state.status,
        "progress": state.progress,
        "downloaded": state.downloaded,
        "total": state.total,
    });
    if let Some(installer) = state.installer {
        value["installerPath"] = json!(installer.to_string_lossy());
    }
    if let Some(error) = state.error {
        value["error"] = json!(error);
    }
    if let Some(version) = state.version {
        value["version"] = json!(version);
    }
    value
}

impl State {
    /// Whether it is downloaded: that version (any, if it isn't known), and its file is still there.
    fn has(&self, version: Option<&str>) -> bool {
        self.status == "ready"
            && (version.is_none() || self.version.is_none() || self.version.as_deref() == version)
            && self
                .installer
                .as_deref()
                .is_some_and(std::path::Path::is_file)
    }
}

/// Whether the installer of a version is downloaded.
pub fn is_ready(version: &str) -> bool {
    STATE.lock().unwrap().has(Some(version))
}

/// Starts the download (nothing if it is downloading, installing, or that version is ready) and answers the state.
pub fn start(version: Option<&str>) -> Value {
    {
        let mut state = STATE.lock().unwrap();
        if matches!(state.status, "downloading" | "installing") || state.has(version) {
            drop(state);
            return get();
        }
        *state = State {
            status: "downloading",
            version: version.map(String::from),
            ..State::default()
        };
    }
    tokio::spawn(async {
        match download().await {
            Ok(installer) => {
                tracing::info!("Actualización preparada: {}", installer.display());
                let mut state = STATE.lock().unwrap();
                state.status = "ready";
                state.progress = 100.0;
                state.installer = Some(installer);
            }
            Err(e) => {
                tracing::error!("Error descargando actualización: {e}");
                let mut state = STATE.lock().unwrap();
                state.status = "error";
                state.error = Some(e.to_string());
            }
        }
    });
    get()
}

/// Downloads a version and waits for it. Without progress for a minute, it isn't waited for any longer.
pub async fn download_version(version: &str) -> anyhow::Result<()> {
    start(Some(version));
    let mut last = (0, Instant::now());
    loop {
        let state = STATE.lock().unwrap().clone();
        match state.status {
            "downloading" => {}
            "error" => anyhow::bail!(state.error.unwrap_or_default()),
            _ => return Ok(()),
        }
        if state.downloaded != last.0 {
            last = (state.downloaded, Instant::now());
        } else if last.1.elapsed() > STALLED {
            anyhow::bail!("La descarga no avanza.");
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
}

async fn download() -> anyhow::Result<PathBuf> {
    let response = http()
        .get(format!("{}/wavyn-moderation/download", *BACKEND))
        .header("Accept", "application/octet-stream")
        .send()
        .await?;
    if !response.status().is_success() {
        anyhow::bail!(tr!(
            "desktop.update.errorDownloadingTheUpdateHttp",
            status = response.status().as_u16()
        ));
    }
    let total = response.content_length().unwrap_or(0);
    let directory = crate::updater::directory();
    tokio::fs::create_dir_all(&directory).await?;
    let installer = directory.join("Wavyn-Moderation-update.exe");
    tracing::info!("Instalador temporal: {}", installer.display());
    let _ = tokio::fs::remove_file(&installer).await;
    let mut file = tokio::fs::File::create(&installer).await?;
    let mut downloaded = 0u64;
    let mut body = response.bytes_stream();
    while let Some(chunk) = body.next().await {
        let chunk = chunk?;
        file.write_all(&chunk).await?;
        downloaded += chunk.len() as u64;
        let mut state = STATE.lock().unwrap();
        state.downloaded = downloaded;
        state.total = total;
        state.progress = if total > 0 {
            downloaded as f64 / total as f64 * 100.0
        } else {
            0.0
        };
    }
    file.flush().await?;
    drop(file);
    let size = tokio::fs::metadata(&installer)
        .await
        .map_err(|_| anyhow::anyhow!(tr!("desktop.update.theInstallerWasntCreatedCorrectly")))?
        .len();
    if size == 0 {
        anyhow::bail!(tr!("desktop.update.theDownloadedInstallerIsEmpty"));
    }
    tracing::info!("Descarga completada: {size} bytes");
    Ok(installer)
}

pub fn installer_path() -> Option<PathBuf> {
    STATE.lock().unwrap().installer.clone()
}

pub fn mark_installing() -> anyhow::Result<()> {
    let mut state = STATE.lock().unwrap();
    if state.status != "ready" {
        anyhow::bail!(tr!("desktop.update.theUpdateIsNotReadyToBe"));
    }
    if state.installer.is_none() {
        anyhow::bail!(tr!("desktop.update.thereIsNoInstallerPath"));
    }
    state.status = "installing";
    Ok(())
}

/// The updater could not start: the downloaded installer can be installed again.
pub fn installing_failed() {
    let mut state = STATE.lock().unwrap();
    if state.status == "installing" {
        state.status = "ready";
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_version_asked_for_is_ready() {
        let state = State {
            status: "ready",
            installer: std::env::current_exe().ok(),
            version: Some("1.2.3".into()),
            ..State::default()
        };
        assert!(state.has(Some("1.2.3")));
        assert!(state.has(None));
        assert!(!state.has(Some("1.2.4")));
        let deleted = State {
            installer: Some("nothing.exe".into()),
            ..state
        };
        assert!(!deleted.has(Some("1.2.3")));
    }
}
