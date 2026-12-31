//! The installation of an update. The app closes so the installer can replace it, but how it goes is still seen: a copy of
//! the exe (`--update`, in the download folder) shows the window of the installer (setup.rs of Wavyn-Core), and only then
//! the app closes. When it finishes it opens the installed app, and that window closes once the one of the app is on
//! screen. So there is always a window.

use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::winsys;

/// The icon of the window of the installer, which needs nothing of the installed app (it is being replaced).
pub const ICON: &[u8] = include_bytes!("../../icons/Wavyn-Moderation.png");
/// The name of the copy of the exe that installs: the installer only closes `Wavyn - Moderation.exe`.
const UPDATER_NAME: &str = "wavyn-updater.exe";
/// Where the installer of installer/wavyn.nsi is (HKCU).
pub const INSTALL_REGISTRY_KEY: &str = r"Software\4e9347b4-897d-41ed-9f3b-5123382c451a";

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum InstallStatus {
    Installing,
    Done,
    Error,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct InstallState {
    pub status: InstallStatus,
    pub from_version: String,
    pub version: Option<String>,
    pub started_at: u128,
    pub finished_at: Option<u128>,
    pub error: Option<String>,
}

fn now_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

/// %TEMP%\Wavyn-Moderation-update: the downloaded installer (server/update.rs), the updater, its state and the log.
pub fn directory() -> PathBuf {
    std::env::temp_dir().join("Wavyn-Moderation-update")
}

fn state_path(directory: &Path) -> PathBuf {
    directory.join("install-state.json")
}

fn log_path(directory: &Path) -> PathBuf {
    directory.join("install.log")
}

fn read_state(directory: &Path) -> Option<InstallState> {
    std::fs::read_to_string(state_path(directory))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
}

/// Whether the last installation failed (the app that opens then is still the previous version).
pub fn last_install_failed() -> bool {
    read_state(&directory()).is_some_and(|state| state.status == InstallStatus::Error)
}

/// Before installing by hand (setup.rs of Wavyn-Core): what an update left is no longer the last installation.
pub fn forget_last_install(directory: &Path) {
    let _ = std::fs::remove_file(state_path(directory));
    let _ = std::fs::remove_file(log_path(directory));
}

fn write_state(directory: &Path, state: &InstallState) {
    if let Ok(text) = serde_json::to_string(state) {
        let _ = std::fs::write(state_path(directory), text);
    }
}

/// The lines the installer wrote (UTF-16 LE, see Log in installer/wavyn.nsi).
pub fn read_log(directory: &Path) -> Vec<String> {
    let Ok(bytes) = std::fs::read(log_path(directory)) else {
        return Vec::new();
    };
    decode_log(&bytes)
}

fn decode_log(bytes: &[u8]) -> Vec<String> {
    let bytes = bytes.strip_prefix(&[0xff, 0xfe]).unwrap_or(bytes);
    let units: Vec<u16> = bytes
        .as_chunks::<2>()
        .0
        .iter()
        .map(|c| u16::from_le_bytes(*c))
        .collect();
    String::from_utf16_lossy(&units)
        .lines()
        .map(str::trim_end)
        .filter(|l| !l.is_empty())
        .map(String::from)
        .collect()
}

/// Written when a window is on screen: the one of the updater, which the app waits for before closing, and then the one of
/// the installed app, which the updater waits for before closing its own.
pub fn shown_mark() -> PathBuf {
    directory().join("window-shown")
}

/// Waits (up to the time given) until that window is on screen. Returns whether it is.
pub fn wait_until_shown(timeout: Duration) -> bool {
    let mark = shown_mark();
    let until = std::time::Instant::now() + timeout;
    while std::time::Instant::now() < until {
        if mark.exists() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    false
}

/// Starts the installation from the app: the copy of the exe that shows the window of the installer, waits for this
/// process to end, runs the installer and opens the installed app. The caller closes the app once that window is shown.
pub fn start(installer: &Path, from_version: &str, version: Option<&str>) -> anyhow::Result<()> {
    let directory = directory();
    let updater = directory.join(UPDATER_NAME);
    std::fs::copy(std::env::current_exe()?, &updater)?;
    let _ = std::fs::remove_file(log_path(&directory));
    let _ = std::fs::remove_file(shown_mark());
    write_state(
        &directory,
        &InstallState {
            status: InstallStatus::Installing,
            from_version: from_version.to_string(),
            version: version.map(String::from),
            started_at: now_ms(),
            finished_at: None,
            error: None,
        },
    );
    let installer = installer.display().to_string();
    let pid = std::process::id().to_string();
    winsys::spawn_detached(&updater, &["--update", &installer, "--pid", &pid])?;
    Ok(())
}

/// The version of the update that is being installed (see start).
pub fn version_to_install() -> Option<String> {
    read_state(&directory())?.version
}

/// Keeps how the update went, for last_install_failed.
pub fn finish(directory: &Path, error: Option<&String>) {
    let Some(mut state) = read_state(directory) else {
        return;
    };
    state.status = if error.is_some() {
        InstallStatus::Error
    } else {
        InstallStatus::Done
    };
    state.error = error.cloned();
    state.finished_at = Some(now_ms());
    write_state(directory, &state);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_log_is_utf16() {
        let mut bytes = vec![0xff, 0xfe];
        for unit in
            "Paso 1/5: Cerrando Wavyn...\r\n\r\nWavyn no está en ejecución.\r\n".encode_utf16()
        {
            bytes.extend(unit.to_le_bytes());
        }
        assert_eq!(
            decode_log(&bytes),
            ["Paso 1/5: Cerrando Wavyn...", "Wavyn no está en ejecución."]
        );
    }
}
