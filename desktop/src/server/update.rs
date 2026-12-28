//! The download of an update: the installer of the backend to %TEMP%\Wavyn-Moderation-update\Wavyn-Moderation-update.exe, with
//! its progress for the page; the desktop app installs it (only that file, updater.rs).

use crate::i18n::tr;
use std::path::PathBuf;
use std::sync::Mutex;

use futures_util::StreamExt;
use serde_json::{Value, json};
use tokio::io::AsyncWriteExt;

use super::{BACKEND, http};

#[derive(Clone, Default)]
struct State {
    status: &'static str,
    progress: f64,
    downloaded: u64,
    total: u64,
    installer: Option<PathBuf>,
    error: Option<String>,
}

static STATE: Mutex<State> = Mutex::new(State {
    status: "idle",
    progress: 0.0,
    downloaded: 0,
    total: 0,
    installer: None,
    error: None,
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
    value
}

/// Starts the download (nothing if it is downloading or ready) and answers the state.
pub fn start() -> Value {
    {
        let mut state = STATE.lock().unwrap();
        if state.status == "downloading" || state.status == "ready" {
            drop(state);
            return get();
        }
        *state = State {
            status: "downloading",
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
