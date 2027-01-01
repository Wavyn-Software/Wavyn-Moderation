//! The API of the app (/api, in the router of web.rs): the same routes and answers the web had (src/routes/api), and
//! the ones of the settings and the updates.

use crate::i18n::tr;
use std::time::Duration;

use axum::Router;
use axum::body::Bytes;
use axum::extract::Path;
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::routing::post;
use serde_json::{Value, json};

use super::{BACKEND, host, http, settings, update};

pub fn router<S: Clone + Send + Sync + 'static>() -> Router<S> {
    Router::new()
        .route("/api/changelog", get(changelog))
        .route("/api/changelog/{version}", get(changelog_version))
        .route("/api/settings", get(settings_list).put(settings_put))
        .route("/api/error-reports", get(error_reports))
        .route("/api/update", post(update_start))
        .route("/api/update/current", get(update_current))
        .route("/api/update/install", post(update_install))
        .route("/api/update/status", get(update_status))
        .route("/api/update/version", get(update_version))
        .merge(super::routes::router())
        .layer(axum::middleware::from_fn(same_origin))
}

/// The actions are only accepted from the page of the app itself: any web open in the browser could send requests to
/// localhost.
async fn same_origin(request: axum::extract::Request, next: axum::middleware::Next) -> Response {
    let method = request.method();
    if method == axum::http::Method::GET || method == axum::http::Method::HEAD {
        return next.run(request).await;
    }
    let headers = request.headers();
    let host = headers.get(header::HOST).and_then(|h| h.to_str().ok());
    let origin = headers
        .get(header::ORIGIN)
        .and_then(|o| o.to_str().ok())
        .and_then(|o| reqwest::Url::parse(o).ok());
    let same = match (origin, host) {
        (Some(origin), Some(host)) => {
            let origin_host = match origin.port() {
                Some(port) => format!("{}:{port}", origin.host_str().unwrap_or_default()),
                None => origin.host_str().unwrap_or_default().to_string(),
            };
            origin_host.eq_ignore_ascii_case(host)
        }
        _ => false,
    };
    if !same {
        return reply(
            StatusCode::FORBIDDEN,
            json!({ "error": tr!("moderation.desktop.api.requestNotAllowed") }),
        );
    }
    next.run(request).await
}

// ── Helpers ──────────────────────────────────────────────────────────────────────────────────────────────────────────

pub(super) fn reply(status: StatusCode, body: Value) -> Response {
    (status, axum::Json(body)).into_response()
}

pub(super) fn json_ok(body: Value) -> Response {
    reply(StatusCode::OK, body)
}

/// The answer of a route: its JSON (no-store), or `{ error }` with the status of a `UserError` (500 with a generic
/// message otherwise).
pub(super) async fn respond(work: impl Future<Output = anyhow::Result<Value>>) -> Response {
    match work.await {
        Ok(value) => no_store(json_ok(value)),
        Err(e) => {
            let (status, message) = super::error_parts(&e);
            if status == 500 {
                tracing::error!("[API] {e:#}");
            }
            no_store(reply(status_code(status), json!({ "error": message })))
        }
    }
}

fn status_code(code: u16) -> StatusCode {
    StatusCode::from_u16(code).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR)
}

pub(super) fn no_store(mut response: Response) -> Response {
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

/// The body as JSON (None if it isn't).
pub(super) fn body_json(body: &Bytes) -> Option<Value> {
    serde_json::from_slice(body).ok()
}

/// The text of a field of the body, or `fallback` (what `String(value)` gives in JavaScript for a missing one).
fn string_or(value: Option<&Value>, fallback: &str) -> String {
    match value {
        Some(Value::String(text)) => text.clone(),
        Some(Value::Null) | None => fallback.to_string(),
        Some(other) => other.to_string(),
    }
}

// ── The backend (changelog, version) ─────────────────────────────────────────────────────────────────────────────────

async fn backend_json(url: &str) -> Result<Value, Response> {
    let failure = |e: &dyn std::fmt::Display| {
        tracing::error!("Error obteniendo {url}: {e}");
        reply(
            StatusCode::INTERNAL_SERVER_ERROR,
            json!({ "error": e.to_string() }),
        )
    };
    let response = http()
        .get(url)
        .header("Cache-Control", "no-store")
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .map_err(|e| failure(&e))?;
    let code = response.status().as_u16();
    if !response.status().is_success() {
        return Err(reply(
            status_code(code),
            json!({ "error": tr!("desktop.api.theBackendAnsweredWithHttp", code = code) }),
        ));
    }
    response.json::<Value>().await.map_err(|e| failure(&e))
}

async fn changelog() -> Response {
    changelog_of(format!("{}/wavyn-moderation/changelog", *BACKEND)).await
}

async fn changelog_version(Path(version): Path<String>) -> Response {
    if version.is_empty() {
        return reply(
            StatusCode::BAD_REQUEST,
            json!({ "error": "missing_version" }),
        );
    }
    let version =
        percent_encoding::utf8_percent_encode(&version, percent_encoding::NON_ALPHANUMERIC);
    changelog_of(format!("{}/wavyn-moderation/changelog/{version}", *BACKEND)).await
}

async fn changelog_of(url: String) -> Response {
    match backend_json(&url).await {
        Ok(Value::Null) | Ok(Value::Bool(false)) => reply(
            StatusCode::BAD_GATEWAY,
            json!({ "error": tr!("desktop.api.theBackendDidntReturnAValidChangelog") }),
        ),
        Ok(data) => json_ok(data),
        Err(response) => response,
    }
}

async fn update_version() -> Response {
    match backend_json(&format!("{}/wavyn-moderation/version", *BACKEND)).await {
        Ok(data) => match data
            .get("version")
            .and_then(Value::as_str)
            .filter(|v| !v.is_empty())
        {
            Some(version) => json_ok(json!({ "version": version })),
            None => reply(
                StatusCode::BAD_GATEWAY,
                json!({ "error": tr!("desktop.api.theBackendDidntReturnAValidVersion") }),
            ),
        },
        Err(response) => response,
    }
}

// ── Updates ──────────────────────────────────────────────────────────────────────────────────────────────────────────

async fn update_start(body: Bytes) -> Response {
    let body = body_json(&body).unwrap_or_default();
    let version = body.get("version").and_then(Value::as_str);
    json_ok(update::start(version))
}

async fn update_status() -> Response {
    json_ok(update::get())
}

async fn update_install(body: Bytes) -> Response {
    let body = body_json(&body).unwrap_or_default();
    let version = body.get("version").and_then(Value::as_str);
    match super::install_update(version) {
        Ok(installer) => json_ok(json!({ "installerPath": installer.to_string_lossy() })),
        Err(e) => {
            tracing::error!("Error instalando actualización: {e}");
            reply(
                StatusCode::INTERNAL_SERVER_ERROR,
                json!({ "status": "error", "progress": 0, "downloaded": 0, "total": 0, "error": e.to_string() }),
            )
        }
    }
}

/// The version running. While an update is installed the app is closed; when it opens again it answers the new one and
/// the open pages reload.
async fn update_current() -> Response {
    no_store(json_ok(json!({
        "version": env!("WAVYN_VERSION"),
        "available": host().and_then(|host| host.available_version()),
    })))
}

// ── Settings ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/// The tokens of the accounts are kept in the settings: the page never gets them.
fn is_secret(key: &str) -> bool {
    key.starts_with("account.")
}

async fn settings_list() -> Response {
    let mut list = settings::all();
    list.retain(|setting| !is_secret(&setting.key));
    json_ok(json!(list))
}

/// Whether the page can send its errors (lib/errorReports.ts of Wavyn-Core).
async fn error_reports() -> Response {
    no_store(json_ok(json!({ "sending": crate::errors::sending() })))
}

async fn settings_put(body: Bytes) -> Response {
    let body = body_json(&body).unwrap_or_default();
    let key = string_or(body.get("key"), "undefined");
    let value = string_or(body.get("value"), "null");
    if is_secret(&key) {
        return reply(
            StatusCode::FORBIDDEN,
            json!({ "error": tr!("moderation.desktop.api.thatSettingCantBeChanged") }),
        );
    }
    if key == settings::LANGUAGE && !crate::i18n::change(&value) {
        return reply(
            StatusCode::BAD_REQUEST,
            json!({ "error": tr!("desktop.api.thatLanguageIsNotAvailable") }),
        );
    }
    if let Err(e) = settings::set(&key, &value) {
        tracing::error!("[Settings] {e}");
        return reply(
            StatusCode::INTERNAL_SERVER_ERROR,
            json!({ "error": "Internal server error" }),
        );
    }
    if key == settings::LANGUAGE
        && let Some(host) = host()
    {
        host.language_changed();
    }
    if key == crate::errors::SETTING {
        crate::errors::change(value == "true");
    }
    if key == settings::AUTO_START
        && let Some(host) = host()
    {
        host.apply_auto_start(value == "true");
    }
    json_ok(json!({ "ok": true }))
}
