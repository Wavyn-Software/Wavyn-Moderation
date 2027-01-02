//! Wavyn - Moderation: the page of the app (http://localhost:5190, in its window), its server (the WebSocket of the overlays, the API and the
//! connections to StreamElements, Twitch, Kick and YouTube), the updates and its icon in the tray.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
#[path = "../../node_modules/@wavyn/core/desktop/errors.rs"]
mod errors;
mod i18n;
mod instance;
#[path = "../../node_modules/@wavyn/core/desktop/login.rs"]
mod login;
#[path = "../../node_modules/@wavyn/core/desktop/platform.rs"]
mod platform;
#[path = "../../node_modules/@wavyn/core/desktop/restart.rs"]
mod restart;
mod server;
#[path = "../../node_modules/@wavyn/core/desktop/setup.rs"]
mod setup;
mod tray;
mod update;
mod updater;
mod web;
mod window;
mod winsys;

use tao::event::Event;
use tao::event_loop::{ControlFlow, EventLoopBuilder};

use crate::app::{App, Paths, UiEvent};

fn main() {
    let argv: Vec<String> = std::env::args().skip(1).collect();
    // The copy of the exe that shows the window of the installer. It leaves nothing in the data of the app
    if let [flag, installer, ..] = argv.as_slice()
        && flag == "--setup"
    {
        i18n::load_for_setup();
        setup::install(installer.into());
    }
    // And the one that shows the window of the uninstaller
    if let [flag, uninstaller, folder, ..] = argv.as_slice()
        && flag == "--uninstall"
    {
        i18n::load_for_setup();
        setup::uninstall(uninstaller.into(), folder.into());
    }
    i18n::load();
    let dev = argv.iter().any(|arg| arg == "--dev");
    // The copy of the exe that installs an update (updater.rs)
    let updating = argv.iter().any(|arg| arg == "--update");
    let vite = dev && argv.iter().any(|arg| arg == "--vite");
    let paths = Paths::new(dev);

    let _ = std::fs::create_dir_all(&paths.logs);
    let file = tracing_appender::rolling::Builder::new()
        .rotation(tracing_appender::rolling::Rotation::DAILY)
        .filename_prefix(if updating { "updater" } else { "wavyn" })
        .filename_suffix("log")
        .max_log_files(14)
        .build(&paths.logs)
        .ok();
    let (writer, _log_guard) = match file {
        Some(file) => tracing_appender::non_blocking(file),
        None => tracing_appender::non_blocking(std::io::stdout()),
    };
    {
        use sentry::integrations::tracing::{BreadcrumbLayer, ErrorLayer};
        use tracing::Level;
        use tracing_subscriber::filter::{LevelFilter, filter_fn};
        use tracing_subscriber::prelude::*;
        let file_layer = tracing_subscriber::fmt::layer()
            .with_writer(writer)
            .with_ansi(false);
        let stdout_layer =
            dev.then(|| tracing_subscriber::fmt::layer().with_writer(std::io::stdout));
        tracing_subscriber::registry()
            .with(
                tracing_subscriber::EnvFilter::try_from_default_env()
                    .unwrap_or_else(|_| "info,hyper=warn,reqwest=warn".into()),
            )
            .with(file_layer)
            .with(stdout_layer)
            // The errors (tracing::error!) go to Sentry, with the previous notices and info lines as breadcrumbs.
            // Without a Sentry client (development, or before app::start_sentry) it does nothing.
            .with(BreadcrumbLayer::new().with_filter(filter_fn(|metadata| {
                matches!(*metadata.level(), Level::WARN | Level::INFO)
            })))
            .with(ErrorLayer::new().with_filter(LevelFilter::ERROR))
            .init();
    }

    if updating {
        let installer = argv.iter().skip_while(|arg| *arg != "--update").nth(1);
        let Some(installer) = installer else {
            tracing::error!("Falta el instalador de la actualización.");
            return;
        };
        let app = argv
            .iter()
            .position(|arg| arg == "--pid")
            .and_then(|index| argv.get(index + 1)?.parse().ok());
        setup::update(installer.into(), app);
    }

    // Restarted from the tray: the previous process has to end first (it still has the mutex and the ports)
    let reopened = restart::Reopen::from_args(&argv);
    if let Some(reopened) = &reopened {
        reopened.wait_for_previous();
    }

    if !instance::acquire(dev) {
        tracing::info!(
            "Wavyn ya está ejecutándose: se pasan los argumentos a la instancia abierta."
        );
        if let Err(e) = instance::forward(&paths.launcher, argv) {
            tracing::warn!("No se pudo avisar a la instancia abierta: {e}");
        }
        return;
    }

    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .expect("tokio runtime");
    let event_loop = EventLoopBuilder::<UiEvent>::with_user_event().build();

    let proxy = std::sync::Mutex::new(event_loop.create_proxy());
    tray_icon::menu::MenuEvent::set_event_handler(Some(std::sync::Arc::new(
        move |event: tray_icon::menu::MenuEvent| {
            let _ = proxy.lock().unwrap().send_event(UiEvent::Menu(event.id));
        },
    )));
    let proxy = std::sync::Mutex::new(event_loop.create_proxy());
    tray_icon::TrayIconEvent::set_event_handler(Some(move |event| {
        let _ = proxy.lock().unwrap().send_event(UiEvent::Tray(event));
    }));

    let app = App::new(
        dev,
        vite,
        paths,
        event_loop.create_proxy(),
        runtime.handle().clone(),
    );
    runtime.spawn(app.clone().start(argv));

    let mut tray = None;
    let proxy = event_loop.create_proxy();
    let mut window = window::AppWindow::new(
        &winsys::shown_name(dev),
        app::LOCAL_URL,
        &app.paths.user_data,
        window::Toolbar {
            own_origins: vec![
                app::LOCAL_URL.to_string(),
                "http://127.0.0.1:5190".to_string(),
            ],
            hidden_params: Vec::new(),
            // The tooltips of the app (src/styles/Components/_AppTooltip.scss), with the arrow up to the bar
            tooltip_class: "app-tooltip app-tooltip--below app-tooltip--visible".to_string(),
            tooltip_style: String::new(),
        },
        move |url| {
            let _ = proxy.send_event(UiEvent::ShowPlatformPage(url));
        },
    );
    event_loop.run(move |event, target, control_flow| {
        *control_flow = ControlFlow::Wait;
        // The runtime lives as long as the loop
        let _ = &runtime;
        if let Event::WindowEvent {
            window_id, event, ..
        } = &event
        {
            window.on_event(*window_id, event);
        }
        if let Event::UserEvent(event) = event {
            match event {
                UiEvent::ShowTray => {
                    if tray.is_none() {
                        match tray::create(&app) {
                            Ok(icon) => tray = Some(icon),
                            Err(e) => {
                                tracing::error!("No se pudo crear el icono de la bandeja: {e}")
                            }
                        }
                    }
                }
                UiEvent::UpdateTray => {
                    if let Some(tray) = &tray {
                        tray::refresh(tray, &app);
                    }
                }
                UiEvent::ShowWindow { url, mark } => window.show(target, url.as_deref(), mark),
                UiEvent::ShowPlatformPage(url) => window.show_platform_page(target, &url),
                UiEvent::SaveWindowPlacement(saved) => {
                    window.save_now();
                    let _ = saved.send(());
                }
                UiEvent::ReopenWindow { url, minimized } => {
                    window.reopen(target, url.as_deref(), minimized)
                }
                UiEvent::CloseWindow => window.close(),
                UiEvent::Menu(id) => tray::on_menu(&app, &id),
                UiEvent::Tray(event) => tray::on_tray(&app, &event),
                UiEvent::Quit => {
                    let state = window.state();
                    window.close();
                    tray.take();
                    app.open_restarted(state);
                    // The server is closed by App::shutdown
                    std::process::exit(0);
                }
            }
        }
    });
}
