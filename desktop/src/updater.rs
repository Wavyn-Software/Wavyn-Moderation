//! The installation of an update, as in pedidos-windows. The app closes so the installer can replace it, but how it goes
//! is still seen: a copy of the exe (`--update`, in the download folder) first shows a static page (install.html, with
//! the log the installer writes) in a window of its own, and only then the app closes. It also takes the port of the
//! page for the other pages while the installer runs. Reloading it shows the log again, from the files. When it
//! finishes it opens the installed app, which opens its window on the same page and log (/install) and serves them
//! until the next one; the window of the updater closes once that one is on screen.

use crate::i18n::tr;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::Router;
use axum::http::{StatusCode, header};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{any, get};
use serde::{Deserialize, Serialize};
use serde_json::json;

use tao::dpi::PhysicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy, EventLoopWindowTarget};
use tao::window::Window;

use crate::{window, winsys};

/// The page of the installation: plain HTML, it needs nothing of the app (which is being replaced).
const INSTALL_PAGE: &str = include_str!("install.html");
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

fn write_state(directory: &Path, state: &InstallState) {
    if let Ok(text) = serde_json::to_string(state) {
        let _ = std::fs::write(state_path(directory), text);
    }
}

/// The lines the installer wrote (UTF-16 LE, see Log in installer/wavyn.nsi).
fn read_log(directory: &Path) -> Vec<String> {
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

/// GET /api/update/install-log: the last installation and its log, for install.html (also in the app).
pub async fn install_log() -> Response {
    let directory = directory();
    let Some(state) = read_state(&directory) else {
        return (
            StatusCode::NOT_FOUND,
            axum::Json(json!({ "error": tr!("desktop.app.thereIsNoInstallation") })),
        )
            .into_response();
    };
    (
        [(header::CACHE_CONTROL, "no-store")],
        axum::Json(json!({ "state": state, "log": read_log(&directory) })),
    )
        .into_response()
}

/// GET /install: the page of the last installation, also from the app.
pub async fn install_page() -> Response {
    (
        [(header::CACHE_CONTROL, "no-store")],
        Html(crate::i18n::page(INSTALL_PAGE)),
    )
        .into_response()
}

/// The routes of the installation in the app: the page and its log.
pub fn routes<S: Clone + Send + Sync + 'static>() -> Router<S> {
    Router::new()
        .route("/install", get(install_page))
        .route("/api/update/install-log", get(install_log))
}

/// Written when a window shows the page of the installation (window::webview_builder): the one of the updater, which
/// the app waits for before closing, and then the one of the installed app, which the updater waits for before closing
/// its own. So there is always a window on screen.
pub fn shown_mark() -> PathBuf {
    directory().join("window-shown")
}

/// Waits (up to the time given) until a window shows the page of the installation. Returns whether it did.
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

/// Starts the installation from the app: the copy of the exe that shows the page of the installation, waits for the
/// port, runs the installer and opens the installed app. The caller closes the app once that page is shown.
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
    let app = std::env::current_exe()?.display().to_string();
    let installer = installer.display().to_string();
    winsys::spawn_detached(&updater, &["--update", &installer, "--app", &app])?;
    Ok(())
}

fn router() -> Router {
    Router::new()
        .route("/api/update/install-log", get(install_log))
        .route(
            "/api/{*rest}",
            any(|| async {
                (
                    StatusCode::SERVICE_UNAVAILABLE,
                    axum::Json(json!({ "error": tr!("desktop.app.anUpdateIsBeingInstalled"), "installing": true })),
                )
            }),
        )
        .fallback(install_page)
}

/// The port of the page, on IPv4 and IPv6 (localhost can be either), once the app has freed it.
async fn bind() -> Vec<tokio::net::TcpListener> {
    for _ in 0..120 {
        if let Ok(ipv4) = tokio::net::TcpListener::bind(("127.0.0.1", crate::app::PORT)).await {
            let mut listeners = vec![ipv4];
            if let Ok(ipv6) = tokio::net::TcpListener::bind(("::1", crate::app::PORT)).await {
                listeners.push(ipv6);
            }
            return listeners;
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
    Vec::new()
}

/// What the installation tells the window of the updater.
#[derive(Debug)]
enum Progress {
    /// The page of the installation is served on this URL (a port of the updater): the window loads it, hidden.
    Show(String),
    /// Its page has loaded: the window is shown in the place of the one of the app, which closes.
    Loaded,
    /// The installed app shows its window (or it failed): the updater closes.
    Finished,
}

/// `--update <installer> --app <exe>`: the copy of the exe that installs the update (see start). First it shows the
/// page of the installation in a window of its own, on a port of its own and in the place of the one of the app, which
/// closes then: there is only one window of the app at a time.
pub fn run(argv: &[String], user_data: &Path) -> anyhow::Result<()> {
    let value = |name: &str| {
        argv.iter()
            .position(|a| a == name)
            .and_then(|i| argv.get(i + 1))
            .cloned()
    };
    let installer = PathBuf::from(
        value("--update")
            .ok_or_else(|| anyhow::anyhow!(tr!("desktop.app.theInstallerIsMissing")))?,
    );
    let app_exe = value("--app").map(PathBuf::from);

    let event_loop = EventLoopBuilder::<Progress>::with_user_event().build();
    let proxy = event_loop.create_proxy();
    std::thread::spawn(move || {
        if let Err(e) = install(&installer, app_exe, &proxy) {
            tracing::error!("Error instalando la actualización: {e}");
        }
        let _ = proxy.send_event(Progress::Finished);
    });

    let mut context = window::web_context(user_data);
    let placement_file = window::placement_file(user_data);
    let loaded = event_loop.create_proxy();
    let mut open: Option<(Window, wry::WebView)> = None;
    let mut shown = false;
    event_loop.run(move |event, target, control_flow| {
        *control_flow = ControlFlow::Wait;
        match event {
            Event::UserEvent(Progress::Show(url)) if open.is_none() => {
                let placement = window::saved_placement(&placement_file, target);
                let loaded = loaded.clone();
                let on_loaded = move || {
                    let _ = loaded.send_event(Progress::Loaded);
                };
                match progress_window(target, &mut context, &url, placement, on_loaded) {
                    Ok(window) => open = Some(window),
                    Err(e) => {
                        tracing::warn!("No se pudo abrir la ventana de la instalación: {e}");
                        // The app doesn't wait for it any longer
                        window::mark_shown(&shown_mark());
                    }
                }
            }
            // Only the first time (the page loaded, or 10 s without it): later the mark is the one of the installed app
            Event::UserEvent(Progress::Loaded) if !shown => {
                shown = true;
                if let Some((window, webview)) = &open {
                    window.set_visible(true);
                    window.set_focus();
                    let _ = webview.focus();
                }
                window::mark_shown(&shown_mark());
            }
            Event::UserEvent(Progress::Finished) => {
                open.take();
                *control_flow = ControlFlow::Exit;
            }
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                open.take();
            }
            _ => {}
        }
    })
}

fn progress_window(
    target: &EventLoopWindowTarget<Progress>,
    context: &mut wry::WebContext,
    url: &str,
    placement: Option<window::Placement>,
    on_loaded: impl Fn() + 'static,
) -> anyhow::Result<(Window, wry::WebView)> {
    let title = tr!("desktop.app.updating", name = winsys::APP_NAME);
    let window = window::build_window(target, &title, placement, PhysicalSize::new(820, 680))?;
    let webview = window::webview_builder(context, url)
        .with_on_page_load_handler(window::on_first_load(on_loaded))
        .build(&window)?;
    Ok((window, webview))
}

/// Serves the page of the installation (first on a port of its own, for its window, then also on the one of the app
/// once it closes, for the other pages), runs the installer and opens the installed app.
fn install(
    installer: &Path,
    app_exe: Option<PathBuf>,
    proxy: &EventLoopProxy<Progress>,
) -> anyhow::Result<()> {
    let directory = directory();
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()?;
    runtime.block_on(async {
        let mut servers = Vec::new();
        match tokio::net::TcpListener::bind(("127.0.0.1", 0)).await {
            Ok(listener) => {
                let port = listener.local_addr().map(|a| a.port()).unwrap_or_default();
                servers.push(tokio::spawn(async move {
                    let _ = axum::serve(listener, router()).await;
                }));
                let _ =
                    proxy.send_event(Progress::Show(format!("http://127.0.0.1:{port}/install")));
                // If its page doesn't load, the window is shown anyway
                let shown = proxy.clone();
                tokio::spawn(async move {
                    tokio::time::sleep(Duration::from_secs(10)).await;
                    let _ = shown.send_event(Progress::Loaded);
                });
            }
            Err(e) => {
                tracing::warn!("No se pudo servir la página de la instalación: {e}");
                window::mark_shown(&shown_mark());
            }
        }

        // The app closes once the window is on screen, and frees its port
        let listeners = bind().await;
        if listeners.is_empty() {
            tracing::warn!(
                "El puerto {} sigue ocupado: se instala igualmente.",
                crate::app::PORT
            );
        } else {
            tracing::info!(
                "Sirviendo la página de la instalación en el puerto {}.",
                crate::app::PORT
            );
        }
        servers.extend(listeners.into_iter().map(|listener| {
            tokio::spawn(async move {
                let _ = axum::serve(listener, router()).await;
            })
        }));
        tracing::info!("Ejecutando el instalador: {}", installer.display());
        // The installer writes its log in %TEMP%\Wavyn-Moderation-update\install.log: this same folder
        let result = tokio::process::Command::new(installer)
            .args(["/S", "--updated", "--log"])
            .status()
            .await;
        let error = match result {
            Ok(status) if status.success() => None,
            Ok(status) => Some(tr!(
                "desktop.app.theInstallerFinishedWithCode",
                code = status.code().unwrap_or(-1)
            )),
            Err(e) => Some(tr!("desktop.app.couldntRunTheInstaller", error = e)),
        };
        match &error {
            None => tracing::info!("Actualización instalada."),
            Some(error) => tracing::error!("{error}"),
        }

        if let Some(mut state) = read_state(&directory) {
            state.status = if error.is_some() {
                InstallStatus::Error
            } else {
                InstallStatus::Done
            };
            state.error = error;
            state.finished_at = Some(now_ms());
            write_state(&directory, &state);
        }

        // The page reads that it finished before the port changes hands
        tokio::time::sleep(Duration::from_millis(1500)).await;
        for server in &servers {
            server.abort();
        }
        tokio::time::sleep(Duration::from_millis(300)).await;
    });
    drop(runtime);

    // The installed app (the folder of the installation in the registry, or the one that started this), also when it
    // failed: the previous version is still there unless its files were already replaced
    let exe = installed_exe()
        .or(app_exe)
        .ok_or_else(|| anyhow::anyhow!(tr!("desktop.app.theInstalledApplicationWasNotFound")))?;
    tracing::info!("Abriendo {}", exe.display());
    let _ = std::fs::remove_file(shown_mark());
    winsys::spawn_detached(&exe, &[])?;
    // This window stays until the one of the installed app is on screen
    if !wait_until_shown(Duration::from_secs(30)) {
        tracing::warn!("La aplicación instalada no ha abierto su ventana a tiempo.");
    }
    Ok(())
}

fn installed_exe() -> Option<PathBuf> {
    let key = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER)
        .open_subkey(INSTALL_REGISTRY_KEY)
        .ok()?;
    let location: String = key.get_value("InstallLocation").ok()?;
    let exe = Path::new(&location).join(format!("{}.exe", winsys::APP_NAME));
    exe.is_file().then_some(exe)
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
