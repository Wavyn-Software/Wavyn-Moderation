//! One instance at a time: a second one (the shortcut opened again, the button of a notification, which Windows opens
//! as wavyn-moderation://...) passes its arguments to the running one and closes. The running one listens on
//! 127.0.0.1 on a random port, written with a token in launcher.json.

use crate::i18n::tr;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::routing::post;
use serde::{Deserialize, Serialize};
use windows::Win32::Foundation::{ERROR_ALREADY_EXISTS, GetLastError};
use windows::Win32::System::Threading::CreateMutexW;
use windows::core::w;

use crate::app::App;

#[derive(Serialize, Deserialize)]
struct Launcher {
    port: u16,
    token: String,
}

#[derive(Serialize, Deserialize)]
struct SecondInstance {
    argv: Vec<String>,
}

/// Whether this is the only instance. The mutex lives as long as the process.
pub fn acquire(dev: bool) -> bool {
    let name = if dev {
        w!("Local\\com.xtomanuel.wavyn-moderation.dev")
    } else {
        w!("Local\\com.xtomanuel.wavyn-moderation")
    };
    match unsafe { CreateMutexW(None, true, name) } {
        Ok(handle) => {
            let exists = unsafe { GetLastError() } == ERROR_ALREADY_EXISTS;
            // Never closed: it is released when the process ends
            let _ = handle;
            !exists
        }
        Err(_) => true,
    }
}

/// Passes the arguments to the running instance.
pub fn forward(launcher: &Path, argv: Vec<String>) -> anyhow::Result<()> {
    let launcher: Launcher = serde_json::from_str(&std::fs::read_to_string(launcher)?)?;
    let body = serde_json::to_string(&SecondInstance { argv })?;
    let mut stream = TcpStream::connect_timeout(
        &([127, 0, 0, 1], launcher.port).into(),
        Duration::from_secs(5),
    )?;
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    write!(
        stream,
        "POST /second-instance HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        launcher.token,
        body.len()
    )?;
    let mut response = String::new();
    let _ = stream.read_to_string(&mut response);
    if !response.starts_with("HTTP/1.1 2") {
        anyhow::bail!(tr!("desktop.app.theOpenInstanceDidntAcceptTheArguments"));
    }
    Ok(())
}

async fn second_instance(
    State((app, token)): State<(Arc<App>, Arc<String>)>,
    headers: HeaderMap,
    axum::Json(body): axum::Json<SecondInstance>,
) -> StatusCode {
    let expected = format!("Bearer {token}");
    if headers.get("authorization").and_then(|v| v.to_str().ok()) != Some(expected.as_str()) {
        return StatusCode::FORBIDDEN;
    }
    app.second_instance(body.argv);
    StatusCode::NO_CONTENT
}

/// The listener of the second instances.
pub async fn serve_control(app: Arc<App>) -> anyhow::Result<()> {
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0)).await?;
    let token = uuid::Uuid::new_v4().to_string();
    let launcher = Launcher {
        port: listener.local_addr()?.port(),
        token: token.clone(),
    };
    std::fs::create_dir_all(&app.paths.user_data)?;
    std::fs::write(&app.paths.launcher, serde_json::to_string(&launcher)?)?;
    let router = axum::Router::new()
        .route("/second-instance", post(second_instance))
        .with_state((app, Arc::new(token)));
    tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });
    Ok(())
}
