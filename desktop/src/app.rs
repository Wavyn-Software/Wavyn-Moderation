//! The state of the app and what it does: starting (the ports, the server, the window), the notifications,
//! restarting, updates and closing.

use crate::i18n::tr;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::restart::{Reopen, WindowState};
use crate::server;
use crate::update;
use crate::winsys::{self, APP_NAME, NOTIFICATION_PROTOCOL, escape_xml, icon_uri};

/// The page and the API (web.rs).
pub const PORT: u16 = 5190;
/// The ports the app needs: only the one of the page and the API.
const ALL_PORTS: [u16; 1] = [PORT];
pub const LOCAL_URL: &str = "http://localhost:5190";
pub const UPDATE_PAGE_URL: &str = "http://localhost:5190/update";
/// The installer the server downloads (server/services/UpdateService.ts), in the temporary folder.
const INSTALLER_NAME: &str = "Wavyn-Moderation-update.exe";
/// The mark of an update older than this (an installation that failed, the app opened by hand later) doesn't count.
const UPDATE_MARKER_MAX_AGE_MS: u128 = 15 * 60_000;
/// Where the errors of this process are sent. It isn't a secret: it only allows sending them. Empty, nothing is sent.
const SENTRY_DSN: &str = "https://2b159e595748ec889d8d6615e12d29f6@o4512566487482368.ingest.de.sentry.io/4512682024632400";

/// What the thread of the tray (the main one) is asked to do.
#[derive(Debug)]
pub enum UiEvent {
    /// Create the tray icon (the server is running).
    ShowTray,
    /// The available version changed.
    UpdateTray,
    /// Show the window (on that page, if there is one), leaving that mark once it has loaded (window::mark_shown).
    ShowWindow {
        url: Option<String>,
        mark: Option<PathBuf>,
    },
    /// Show a page of Twitch or Kick in its window (platform.rs).
    ShowPlatformPage(String),
    /// Keep where the window is (the window of the updater takes its place), and say so.
    SaveWindowPlacement(std::sync::mpsc::Sender<()>),
    /// Show the window as it was before restarting: on its page, and minimized if it was.
    ReopenWindow {
        url: Option<String>,
        minimized: bool,
    },
    /// Close the window at once (the one of the updater is on screen in its place).
    CloseWindow,
    Quit,
    Menu(tray_icon::menu::MenuId),
    Tray(tray_icon::TrayIconEvent),
}

pub struct Paths {
    /// The logs, the window, the mark of an update and launcher.json. The data of the server
    /// (the database, the files) are in %APPDATA%\Wavyn-Moderation (server::paths).
    pub user_data: PathBuf,
    pub update_marker: PathBuf,
    pub launcher: PathBuf,
    pub logs: PathBuf,
    /// The page (pnpm build, build/client), web\ next to the exe.
    pub web: PathBuf,
    pub icons: PathBuf,
}

impl Paths {
    pub fn new(dev: bool) -> Self {
        let app_data = std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir);
        let user_data = app_data.join(APP_NAME);
        let (web, icons) = if dev {
            let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
            (repo.join("build").join("client"), repo.join("icons"))
        } else {
            let exe_dir = std::env::current_exe()
                .ok()
                .and_then(|p| p.parent().map(Path::to_path_buf))
                .unwrap_or_default();
            (exe_dir.join("web"), exe_dir.join("icons"))
        };
        Self {
            update_marker: user_data.join("update-in-progress"),
            launcher: user_data.join("launcher.json"),
            logs: user_data.join("logs"),
            user_data,
            web,
            icons,
        }
    }

    pub fn icon(&self, name: &str) -> PathBuf {
        self.icons.join(name)
    }
}

pub struct App {
    pub version: &'static str,
    /// `--dev`: development, from the repository (never starts with Windows; always opens its window on launch).
    pub dev: bool,
    /// `--dev --vite`: the pages come from Vite (pnpm dev:web) instead of build/client.
    pub vite: bool,
    pub paths: Paths,
    /// For bcknd.
    pub http: reqwest::Client,
    /// For Vite: without redirects (the page follows them) nor time limit.
    pub local_http: reqwest::Client,
    available_version: StdMutex<Option<String>>,
    ui: StdMutex<tao::event_loop::EventLoopProxy<UiEvent>>,
    tasks: StdMutex<Vec<tokio::task::JoinHandle<()>>>,
    runtime: tokio::runtime::Handle,
    launched: AtomicBool,
    shutting_down: AtomicBool,
    retrying_port: AtomicBool,
    port_action_selected: AtomicBool,
    port_toast: StdMutex<Option<windows::UI::Notifications::ToastNotification>>,
    sentry: StdMutex<Option<sentry::ClientInitGuard>>,
    /// The app opens again when it closes (restart.rs).
    restarting: AtomicBool,
}

fn now_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

async fn port_owners(ports: Vec<u16>) -> Vec<winsys::PortOwner> {
    tokio::task::spawn_blocking(move || winsys::port_owners(&ports))
        .await
        .unwrap_or_default()
}

impl App {
    pub fn new(
        dev: bool,
        vite: bool,
        paths: Paths,
        ui: tao::event_loop::EventLoopProxy<UiEvent>,
        runtime: tokio::runtime::Handle,
    ) -> Arc<Self> {
        let version = env!("WAVYN_VERSION");
        let http = reqwest::Client::builder()
            .user_agent(format!("wavyn-moderation/{version}"))
            .connect_timeout(Duration::from_secs(15))
            .timeout(Duration::from_secs(30))
            .build()
            .expect("HTTP client");
        let local_http = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .no_proxy()
            .connect_timeout(Duration::from_secs(5))
            .build()
            .expect("HTTP client");
        Arc::new(Self {
            version,
            dev,
            vite,
            paths,
            http,
            local_http,
            available_version: StdMutex::new(None),
            ui: StdMutex::new(ui),
            tasks: StdMutex::new(Vec::new()),
            runtime,
            launched: AtomicBool::new(false),
            shutting_down: AtomicBool::new(false),
            retrying_port: AtomicBool::new(false),
            port_action_selected: AtomicBool::new(false),
            port_toast: StdMutex::new(None),
            sentry: StdMutex::new(None),
            restarting: AtomicBool::new(false),
        })
    }

    fn send_ui(&self, event: UiEvent) {
        let _ = self.ui.lock().unwrap().send_event(event);
    }

    pub fn available_version(&self) -> Option<String> {
        self.available_version.lock().unwrap().clone()
    }

    pub fn apply_auto_start(&self, enabled: bool) {
        if self.dev {
            return;
        }
        match winsys::set_auto_start(enabled) {
            Ok(()) => tracing::info!(
                "Inicio con Windows {}.",
                if enabled { "activado" } else { "desactivado" }
            ),
            Err(e) => tracing::warn!("No se pudo cambiar el inicio con Windows: {e}"),
        }
    }

    /// The window of the app (window.rs), on that page if there is one: it lives on the thread of the tray.
    pub fn open_window(&self, url: Option<&str>) {
        self.send_ui(UiEvent::ShowWindow {
            url: url.map(String::from),
            mark: None,
        });
    }

    /// The picture of the notifications: the PNG, big. From the .ico Windows takes a small size and it looks pixelated.
    fn icon_path(&self) -> PathBuf {
        let png = self.paths.icon("Wavyn-Moderation.png");
        if png.exists() {
            png
        } else {
            self.paths.icon("Wavyn-Moderation.ico")
        }
    }

    fn spawn_task(&self, task: impl std::future::Future<Output = ()> + Send + 'static) {
        let handle = self.runtime.spawn(task);
        self.tasks.lock().unwrap().push(handle);
    }

    // ── Start ────────────────────────────────────────────────────────────────────────────────────────────────────────

    /// Main start, on the runtime: the ports must be free (else a notification asks to close what holds them).
    pub async fn start(self: Arc<Self>, argv: Vec<String>) {
        tracing::info!(
            "Iniciando Wavyn - Moderation v{}{}",
            self.version,
            if self.dev { " (desarrollo)" } else { "" }
        );
        // Before anything else: the notifications it can show (ports in use, update) need the name and the icon
        if let Err(e) = winsys::register_identity(&self.paths.icons, self.dev) {
            tracing::warn!("No se pudo registrar la identidad de las notificaciones: {e}");
        }
        if let Err(e) = crate::instance::serve_control(self.clone()).await {
            tracing::error!("No se pudo iniciar el servidor de control: {e}");
        }
        match self.bind().await {
            Some(listeners) => self.launch(listeners, argv).await,
            None => {
                let owners = port_owners(ALL_PORTS.to_vec()).await;
                self.show_port_error(owners);
            }
        }
    }

    /// The listeners of the page (localhost: IPv4 and, if possible, IPv6), if all the ports are free.
    async fn bind(&self) -> Option<Vec<tokio::net::TcpListener>> {
        let ipv4 = tokio::net::TcpListener::bind(("127.0.0.1", PORT))
            .await
            .ok()?;
        let mut listeners = vec![ipv4];
        if let Ok(ipv6) = tokio::net::TcpListener::bind(("::1", PORT)).await {
            listeners.push(ipv6);
        }
        Some(listeners)
    }

    /// The server, the page, the tray and the updates, with the ports free.
    async fn launch(self: Arc<Self>, listeners: Vec<tokio::net::TcpListener>, argv: Vec<String>) {
        crate::errors::start(self.dev);
        if let Err(e) = server::bootstrap(Box::new(DesktopHost(self.clone()))) {
            self.fail_to_start(&tr!("desktop.app.couldntOpenTheDatabase", error = e));
            return;
        }

        // The registry as the setting says, before anything that can fail or take long
        self.apply_auto_start(is_enabled(server::settings::AUTO_START));

        let router = crate::web::router(self.clone());
        for listener in listeners {
            let router = router.clone();
            self.spawn_task(async move {
                if let Err(e) = axum::serve(listener, router).await {
                    tracing::error!("El servidor de la página se ha detenido: {e}");
                }
            });
        }
        tracing::info!("Página en {LOCAL_URL}");
        self.launched.store(true, Ordering::SeqCst);

        if let Err(e) = server::initialize().await {
            self.fail_to_start(&tr!(
                "desktop.app.couldntStartTheApplicationServer",
                error = e
            ));
            return;
        }
        tracing::info!("Servidor listo.");
        self.send_ui(UiEvent::ShowTray);

        // Opened from a notification left in the Action Center while the app wasn't running: that page is opened instead
        let mut updated = false;
        let reopened = Reopen::from_args(&argv);
        if let Some(reopened) = &reopened {
            // Restarted from the tray: the window as it was (none, if the app was only in the tray)
            match &reopened.window {
                WindowState::Closed => {}
                WindowState::Minimized(url) | WindowState::Open(url) => {
                    self.send_ui(UiEvent::ReopenWindow {
                        url: url.clone(),
                        minimized: matches!(reopened.window, WindowState::Minimized(_)),
                    });
                }
            }
        } else if !self.handle_protocol_args(&argv) {
            updated = self.consume_update_marker();
            if updated {
                // The window of the updater stays until this one is on screen: on the page of the updates, which says
                // the version installed, or on the one of the installation if it failed
                tracing::info!("Arranque tras una actualización: se abre la ventana.");
                let url = if crate::updater::last_install_failed() {
                    UPDATE_PAGE_URL.to_string()
                } else {
                    format!("{UPDATE_PAGE_URL}?updated={}", self.version)
                };
                self.send_ui(UiEvent::ShowWindow {
                    url: Some(url),
                    mark: Some(crate::updater::shown_mark()),
                });
            } else {
                // Always with its window, also when Windows starts it
                self.open_window(None);
            }
        }

        self.start_sentry();
        let app = self.clone();
        // Restarting is not opening Wavyn: an update isn't installed
        let updated = updated || reopened.is_some();
        self.spawn_task(async move {
            app.updates_on_start(updated).await;
        });
        self.spawn_task(update::subscribe(self.clone()));
        tracing::info!("Wavyn - Moderation ejecutándose en segundo plano.");
    }

    fn start_sentry(&self) {
        if self.dev || self.sentry.lock().unwrap().is_some() {
            return;
        }
        let Ok(dsn) = SENTRY_DSN.parse::<sentry::types::Dsn>() else {
            return;
        };
        let mut options = sentry::ClientOptions::default();
        options.dsn = Some(dsn);
        options.release = Some(format!("wavyn-moderation@{}", self.version).into());
        options.environment = Some("production".into());
        options.server_name = Some("desktop".into());
        // Turned off in the settings, from that moment
        options.before_send = Some(Arc::new(crate::errors::filter));
        let guard = sentry::init(options);
        *self.sentry.lock().unwrap() = Some(guard);
    }

    /// Starting failed: a notification and the app closes.
    fn fail_to_start(&self, error: &str) {
        tracing::error!("{error}");
        winsys::notify_text(
            &self.icon_path(),
            &tr!("desktop.app.cantStart", name = APP_NAME),
            error,
        );
        self.shutdown();
    }

    /// Whether this start comes right after an update installed from the page (run_installer), deleting the mark.
    fn consume_update_marker(&self) -> bool {
        let Ok(text) = std::fs::read_to_string(&self.paths.update_marker) else {
            return false;
        };
        let _ = std::fs::remove_file(&self.paths.update_marker);
        text.trim()
            .parse::<u128>()
            .is_ok_and(|at| now_ms().saturating_sub(at) < UPDATE_MARKER_MAX_AGE_MS)
    }

    /// Opening the app again while it runs (its shortcut, a notification): the action of the notification, or its window
    /// (brought to the front if it is open).
    pub fn second_instance(self: &Arc<Self>, argv: Vec<String>) {
        if self.handle_protocol_args(&argv) {
            return;
        }
        // Still waiting for the ports to be freed: there's nothing to open yet
        if !self.launched.load(Ordering::SeqCst) {
            if !self.retrying_port.load(Ordering::SeqCst) {
                let app = self.clone();
                self.runtime.spawn(async move {
                    let owners = port_owners(ALL_PORTS.to_vec()).await;
                    app.show_port_error(owners);
                });
            }
            return;
        }
        // Windows has started it twice: the user hasn't asked for the window
        if argv.iter().any(|arg| arg == winsys::STARTUP_ARG) {
            tracing::info!("Segundo arranque con Windows: no se abre la ventana.");
            return;
        }
        self.open_window(None);
    }

    /// Runs the notification action of the arguments, if there is one. Returns whether there was one.
    fn handle_protocol_args(self: &Arc<Self>, argv: &[String]) -> bool {
        let prefix = format!("{NOTIFICATION_PROTOCOL}://notification/");
        let Some(uri) = argv
            .iter()
            .find(|arg| arg.to_lowercase().starts_with(&prefix))
        else {
            return false;
        };
        let action = uri[prefix.len()..].trim_matches('/').to_lowercase();
        match action.as_str() {
            "port-retry" => {
                self.port_action_selected.store(true, Ordering::SeqCst);
                let app = self.clone();
                self.runtime
                    .spawn(async move { app.retry_after_freeing_ports().await });
            }
            "app-quit" => {
                self.port_action_selected.store(true, Ordering::SeqCst);
                tracing::info!("El usuario ha cerrado Wavyn desde la notificación de los puertos.");
                self.shutdown();
            }
            "update" => self.open_window(Some(UPDATE_PAGE_URL)),
            "open" => self.open_window(None),
            "postpone" => tracing::info!("Actualización pospuesta."),
            other => tracing::warn!("Acción de notificación desconocida: {other}"),
        }
        true
    }

    // ── Ports in use ─────────────────────────────────────────────────────────────────────────────────────────────────

    /// Ports in use, with the actions Reintentar (closes what holds them and starts again) and Cerrar. Dismissing the
    /// notification closes the app.
    fn show_port_error(self: &Arc<Self>, owners: Vec<winsys::PortOwner>) {
        let processes = if owners.is_empty() {
            tr!("desktop.ports.otherApp").to_string()
        } else {
            owners
                .iter()
                .map(|o| {
                    tr!(
                        "desktop.ports.owner",
                        name = o.name,
                        pid = o.pid,
                        port = o.port
                    )
                })
                .collect::<Vec<_>>()
                .join(", ")
        };
        tracing::error!("Puertos ocupados por: {processes}");
        self.port_action_selected.store(false, Ordering::SeqCst);
        if let Some(previous) = self.port_toast.lock().unwrap().take()
            && let Ok(notifier) =
                windows::UI::Notifications::ToastNotificationManager::CreateToastNotifierWithId(
                    &windows::core::HSTRING::from(winsys::APP_USER_MODEL_ID),
                )
        {
            let _ = notifier.Hide(&previous);
        }
        // scenario="reminder": it stays on screen until a button is used
        let xml = format!(
            r#"<toast scenario="reminder"><visual><binding template="ToastGeneric"><image placement="appLogoOverride" src="{icon}" /><text>{title}</text><text>{message}</text><text>{help}</text></binding></visual><actions><action content="{retry}" arguments="{p}://notification/port-retry" activationType="protocol" /><action content="{close}" arguments="{p}://notification/app-quit" activationType="protocol" /></actions></toast>"#,
            icon = icon_uri(&self.icon_path()),
            title = escape_xml(&tr!("desktop.ports.title", name = APP_NAME)),
            message = escape_xml(&tr!("desktop.ports.message", processes = processes)),
            help = escape_xml(tr!("desktop.ports.help")),
            retry = escape_xml(tr!("desktop.ports.retry")),
            close = escape_xml(tr!("desktop.ports.close")),
            p = NOTIFICATION_PROTOCOL,
        );
        let toast = match winsys::show_toast(&xml) {
            Ok(toast) => toast,
            Err(e) => {
                tracing::error!("Error mostrando la notificación de los puertos: {e}");
                self.shutdown();
                return;
            }
        };
        let app = Arc::downgrade(self);
        let handler =
            windows::Foundation::TypedEventHandler::new(
                move |_,
                      args: windows::core::Ref<
                    windows::UI::Notifications::ToastDismissedEventArgs,
                >| {
                    let user_closed =
                        args.as_ref()
                            .and_then(|a| a.Reason().ok())
                            .is_some_and(|r| {
                                r == windows::UI::Notifications::ToastDismissalReason::UserCanceled
                            });
                    if let (true, Some(app)) = (user_closed, app.upgrade()) {
                        let runtime = app.runtime.clone();
                        runtime.spawn(async move {
                            // The action of a button arrives through a second instance, which can come after this event
                            tokio::time::sleep(Duration::from_millis(1500)).await;
                            if !app.port_action_selected.load(Ordering::SeqCst)
                                && !app.retrying_port.load(Ordering::SeqCst)
                                && !app.launched.load(Ordering::SeqCst)
                            {
                                tracing::info!(
                                    "Notificación de los puertos cerrada. Cerrando Wavyn."
                                );
                                app.shutdown();
                            }
                        });
                    }
                    Ok(())
                },
            );
        let _ = toast.Dismissed(&handler);
        *self.port_toast.lock().unwrap() = Some(toast);
    }

    async fn retry_after_freeing_ports(self: Arc<Self>) {
        if self.launched.load(Ordering::SeqCst) || self.retrying_port.swap(true, Ordering::SeqCst) {
            return;
        }
        let owners = port_owners(ALL_PORTS.to_vec()).await;
        let mut killed = std::collections::HashSet::new();
        for owner in &owners {
            if !killed.insert(owner.pid) {
                continue;
            }
            let (pid, name) = (owner.pid, format!("{} (puerto {})", owner.name, owner.port));
            let _ = tokio::task::spawn_blocking(move || winsys::kill_tree(pid, &name)).await;
        }
        tokio::time::sleep(Duration::from_millis(750)).await;
        match self.bind().await {
            Some(listeners) => {
                tracing::info!("Puertos liberados.");
                self.retrying_port.store(false, Ordering::SeqCst);
                self.launch(listeners, Vec::new()).await;
            }
            None => {
                self.retrying_port.store(false, Ordering::SeqCst);
                let owners = port_owners(ALL_PORTS.to_vec()).await;
                self.show_port_error(owners);
            }
        }
    }

    // ── Updates ──────────────────────────────────────────────────────────────────────────────────────────────────────

    /// On start: updates the app if the user chose so, or only looks for a new version. Returns whether it is being
    /// updated. Right after an update it isn't tried again: failing, the app would never stay open.
    async fn updates_on_start(self: &Arc<Self>, updated: bool) -> bool {
        if self.dev || updated || !is_enabled(server::settings::UPDATE_ON_START) {
            // Without waiting: the server it asks may take long to answer
            let app = self.clone();
            self.spawn_task(async move { app.check_for_updates(false).await });
            return false;
        }
        let answer =
            tokio::time::timeout(Duration::from_secs(10), update::available_version(self)).await;
        let version = match answer {
            Ok(Ok(Some(version))) => version,
            Ok(Ok(None)) => return false,
            Ok(Err(e)) => {
                tracing::warn!("No se pudo comprobar si existe una actualización: {e}");
                return false;
            }
            Err(_) => {
                tracing::warn!("La comprobación de la versión no ha respondido a tiempo.");
                return false;
            }
        };
        tracing::info!("Actualización al iniciar: v{version}");
        *self.available_version.lock().unwrap() = Some(version.clone());
        self.send_ui(UiEvent::UpdateTray);
        winsys::notify_text(
            &self.icon_path(),
            &tr!("desktop.update.updating", name = APP_NAME),
            &tr!("desktop.update.updatingText", version = version),
        );
        let result = match server::update::download_version(&version).await {
            Ok(()) => server::install_update(Some(&version)).map(|_| ()),
            Err(e) => Err(e),
        };
        if let Err(e) = result {
            tracing::error!("No se pudo actualizar al iniciar: {e}");
            self.show_update_notification(&version);
            return false;
        }
        true
    }

    /// Marks the new version in the tray and notifies it (once per version). If the user chose so, it is downloaded
    /// first, and the notification says that it can be installed.
    pub fn notify_update(self: &Arc<Self>, version: String) {
        {
            let mut available = self.available_version.lock().unwrap();
            if available.as_deref() == Some(version.as_str()) {
                return;
            }
            *available = Some(version.clone());
        }
        tracing::info!("Nueva versión disponible: v{version}");
        self.send_ui(UiEvent::UpdateTray);
        if !is_enabled(server::settings::AUTO_DOWNLOAD_UPDATES) {
            self.show_update_notification(&version);
            return;
        }
        let app = self.clone();
        self.spawn_task(async move {
            if let Err(e) = server::update::download_version(&version).await {
                tracing::warn!("No se pudo descargar la v{version}: {e}");
            }
            app.show_update_notification(&version);
        });
    }

    fn show_update_notification(&self, version: &str) {
        let message = if server::update::is_ready(version) {
            tr!("desktop.update.downloaded", version = version)
        } else {
            tr!("desktop.update.message", version = version)
        };
        let update_uri = format!("{NOTIFICATION_PROTOCOL}://notification/update");
        winsys::notify(&format!(
            r#"<toast duration="short" launch="{update_uri}" activationType="protocol"><visual><binding template="ToastGeneric"><image placement="appLogoOverride" src="{}" /><text>{}</text><text>{}</text></binding></visual><actions><action content="{}" arguments="{update_uri}" activationType="protocol" /><action content="{}" arguments="{NOTIFICATION_PROTOCOL}://notification/postpone" activationType="protocol" /></actions></toast>"#,
            icon_uri(&self.icon_path()),
            escape_xml(&tr!("desktop.update.title", name = APP_NAME)),
            escape_xml(&message),
            escape_xml(tr!("desktop.update.view")),
            escape_xml(tr!("desktop.update.later")),
        ));
    }

    /// Asks bcknd for the latest version. Asked by hand ("Buscar actualizaciones" of the tray), it also says when it is
    /// up to date, when that version was already notified or when it couldn't be checked.
    pub async fn check_for_updates(self: &Arc<Self>, manual: bool) {
        match update::available_version(self).await {
            Ok(Some(latest)) => {
                if manual && self.available_version().as_deref() == Some(latest.as_str()) {
                    self.show_update_notification(&latest);
                } else {
                    self.notify_update(latest);
                }
            }
            Ok(None) if manual => winsys::notify_text(
                &self.icon_path(),
                &tr!("desktop.app.isUpToDate", name = APP_NAME),
                &tr!(
                    "desktop.app.theLatestVersionIsAlreadyInstalledV",
                    version = self.version
                ),
            ),
            Ok(None) => {}
            Err(e) => {
                tracing::warn!("No se pudo comprobar si existe una actualización: {e}");
                if manual {
                    winsys::notify_text(
                        &self.icon_path(),
                        tr!("desktop.app.couldntCheckTheVersion"),
                        &e.to_string(),
                    );
                }
            }
        }
    }

    /// Installs the update the server downloaded (only that one: %TEMP%\Wavyn-Moderation-update\Wavyn-Moderation-update.exe) and
    /// closes the app once the updater (updater.rs) shows its progress in a window: it then runs
    /// the installer silently and opens the installed app.
    pub fn run_installer(
        self: &Arc<Self>,
        path: &Path,
        version: Option<&str>,
    ) -> anyhow::Result<()> {
        let expected_name = path
            .file_name()
            .is_some_and(|name| name.eq_ignore_ascii_case(INSTALLER_NAME));
        let in_folder = path
            .parent()
            .and_then(|p| p.canonicalize().ok())
            .zip(crate::updater::directory().canonicalize().ok())
            .is_some_and(|(parent, folder)| parent == folder);
        if !expected_name || !in_folder || !path.is_file() {
            anyhow::bail!(tr!("desktop.app.invalidInstaller", path = path.display()));
        }
        tracing::info!("Ejecutando el instalador (silencioso): {}", path.display());
        if let Err(e) = std::fs::write(&self.paths.update_marker, now_ms().to_string()) {
            tracing::warn!("No se pudo guardar la marca de actualización: {e}");
        }
        // The updater shows its progress in a window of its own, in the place of this one, runs it and opens the
        // installed app
        let (saved, wait) = std::sync::mpsc::channel();
        self.send_ui(UiEvent::SaveWindowPlacement(saved));
        let _ = wait.recv_timeout(Duration::from_secs(2));
        let available = self.available_version.lock().unwrap().take();
        crate::updater::start(path, self.version, version.or(available.as_deref()))?;
        self.send_ui(UiEvent::UpdateTray);
        let app = self.clone();
        self.runtime.spawn(async move {
            // The app closes once the page of the installation is on screen
            let shown = tokio::task::spawn_blocking(|| {
                crate::updater::wait_until_shown(Duration::from_secs(15))
            })
            .await
            .unwrap_or(false);
            if !shown {
                tracing::warn!(
                    "La ventana de la instalación no se ha abierto a tiempo: se cierra igualmente."
                );
            }
            // Only one window: this one goes at once, before the server closes
            app.send_ui(UiEvent::CloseWindow);
            app.shutdown();
        });
        Ok(())
    }

    // ── Tray actions ─────────────────────────────────────────────────────────────────────────────────────────────────

    /// Closes the app and opens it again with its window as it is. In a thread of its own: closing the server takes a
    /// while, and the window goes on until then.
    pub fn menu_restart(self: &Arc<Self>) {
        if self.shutting_down.load(Ordering::SeqCst) || self.restarting.swap(true, Ordering::SeqCst)
        {
            return;
        }
        tracing::info!("Reiniciando la aplicación...");
        let app = self.clone();
        std::thread::spawn(move || app.shutdown());
    }

    /// Restarting, with everything closed: the new process, which waits for this one to end.
    pub fn open_restarted(&self, window: WindowState) {
        if !self.restarting.load(Ordering::SeqCst) {
            return;
        }
        if let Err(e) = Reopen::new(window).open(self.dev, self.vite) {
            tracing::error!("No se pudo volver a abrir la aplicación: {e}");
        }
    }

    pub fn menu_check_updates(self: &Arc<Self>) {
        let app = self.clone();
        self.runtime
            .spawn(async move { app.check_for_updates(true).await });
    }

    /// Closes the app: the server, and the tray thread removes the icon and ends the process.
    pub fn shutdown(&self) {
        if self.shutting_down.swap(true, Ordering::SeqCst) {
            return;
        }
        tracing::info!("Cerrando Wavyn - Moderation...");
        for task in self.tasks.lock().unwrap().drain(..) {
            task.abort();
        }
        // The server closes its connections and the database (its WAL folded in), in a thread of its own: this can be
        // called from a task of the runtime, and a task spawned from it would wait in the queue of this blocked worker
        let (done, closed) = std::sync::mpsc::channel();
        let runtime = self.runtime.clone();
        std::thread::spawn(move || {
            runtime.block_on(async {
                let _ = tokio::time::timeout(Duration::from_secs(5), server::shutdown()).await;
            });
            let _ = done.send(());
        });
        let _ = closed.recv_timeout(Duration::from_secs(6));
        let _ = std::fs::remove_file(&self.paths.launcher);
        if let Some(guard) = self.sentry.lock().unwrap().take() {
            guard.flush(Some(Duration::from_secs(2)));
        }
        self.send_ui(UiEvent::Quit);
    }
}

/// Whether a setting is on.
fn is_enabled(key: &str) -> bool {
    server::settings::get(key).as_deref() == Some("true")
}

/// What the server asks of the app: the auto-start setting, running the downloaded installer, the folder of the logs.
struct DesktopHost(Arc<App>);

impl server::Host for DesktopHost {
    fn language_changed(&self) {
        self.0.send_ui(UiEvent::UpdateTray);
    }

    fn apply_auto_start(&self, enabled: bool) {
        self.0.apply_auto_start(enabled);
    }

    fn available_version(&self) -> Option<String> {
        self.0.available_version()
    }

    fn install_update(&self, installer: &Path, version: Option<&str>) -> anyhow::Result<()> {
        self.0.run_installer(installer, version)
    }
}
