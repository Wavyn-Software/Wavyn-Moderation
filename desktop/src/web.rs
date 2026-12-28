//! The HTTP server of the app (localhost:5190): the page (the SPA of pnpm build, build/client), the files of public/ and
//! the API of the server (/api, server/api.rs).

use crate::i18n::tr;
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

use axum::Router;
use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{HeaderName, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use futures_util::TryStreamExt;

use crate::app::App;

/// Vite in development (`pnpm dev:web`, vite.config.ts).
const VITE: &str = "http://127.0.0.1:5194";

pub fn router(app: Arc<App>) -> Router {
    Router::new()
        .merge(crate::updater::routes())
        .merge(crate::server::api::router())
        .fallback(page)
        .with_state(app)
}

/// Headers of a single connection, never passed on (RFC 9110 §7.6.1).
fn is_hop_by_hop(name: &HeaderName) -> bool {
    matches!(
        name.as_str(),
        "connection"
            | "keep-alive"
            | "proxy-connection"
            | "transfer-encoding"
            | "te"
            | "trailer"
            | "upgrade"
            | "host"
    )
}

/// Passes a request on to `base`, streaming its body and the answer.
async fn forward(app: &App, base: &str, request: Request) -> Response {
    let (parts, body) = request.into_parts();
    let path = parts
        .uri
        .path_and_query()
        .map(|p| p.as_str().to_string())
        .unwrap_or_else(|| "/".into());
    let method = reqwest::Method::from_bytes(parts.method.as_str().as_bytes())
        .unwrap_or(reqwest::Method::GET);
    let mut upstream = app.local_http.request(method, format!("{base}{path}"));
    for (name, value) in &parts.headers {
        if !is_hop_by_hop(name) {
            upstream = upstream.header(name.as_str(), value.as_bytes());
        }
    }
    if parts.method != Method::GET && parts.method != Method::HEAD {
        upstream = upstream.body(reqwest::Body::wrap_stream(body.into_data_stream()));
    }
    let response = match upstream.send().await {
        Ok(response) => response,
        Err(error) => {
            tracing::warn!("{base} no responde: {error}");
            return (
                StatusCode::BAD_GATEWAY,
                tr!("desktop.app.viteIsNotRespondingPnpmDevWeb"),
            )
                .into_response();
        }
    };
    let status =
        StatusCode::from_u16(response.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let mut headers = axum::http::HeaderMap::new();
    for (name, value) in response.headers() {
        if let (Ok(name), Ok(value)) = (
            HeaderName::from_bytes(name.as_str().as_bytes()),
            HeaderValue::from_bytes(value.as_bytes()),
        ) && !is_hop_by_hop(&name)
        {
            headers.append(name, value);
        }
    }
    let stream = response.bytes_stream().map_err(std::io::Error::other);
    let mut response = Response::new(Body::from_stream(stream));
    *response.status_mut() = status;
    *response.headers_mut() = headers;
    response
}

/// A file of the page or of public/, or else index.html (the SPA routes its paths itself).
async fn page(State(app): State<Arc<App>>, request: Request) -> Response {
    if request.method() != Method::GET && request.method() != Method::HEAD {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    if app.vite {
        let response = forward(&app, VITE, request).await;
        let is_page = response
            .headers()
            .get(header::CONTENT_TYPE)
            .is_some_and(|kind| kind.as_bytes().starts_with(b"text/html"));
        if !is_page {
            return response;
        }
        // The page in its language, as the installed one below
        let (mut parts, body) = response.into_parts();
        let html = axum::body::to_bytes(body, usize::MAX)
            .await
            .unwrap_or_default();
        parts.headers.remove(header::CONTENT_LENGTH);
        let html = crate::i18n::page(&String::from_utf8_lossy(&html));
        return Response::from_parts(parts, Body::from(html));
    }

    let path = request.uri().path().to_string();
    if let Some(file) = static_file(&app.paths.web, &path)
        && let Ok(bytes) = tokio::fs::read(&file).await
    {
        let mime = mime_guess::from_path(&file).first_or_octet_stream();
        // The files of assets/ have their hash in the name: they never change
        let cache = if path.starts_with("/assets/") {
            "public, max-age=31536000, immutable"
        } else {
            "no-cache"
        };
        return (
            [
                (header::CONTENT_TYPE, mime.as_ref().to_string()),
                (header::CACHE_CONTROL, cache.to_string()),
            ],
            bytes,
        )
            .into_response();
    }
    // A missing file (with an extension) isn't a page of the app
    if path.starts_with("/assets/") || Path::new(&path).extension().is_some() {
        return StatusCode::NOT_FOUND.into_response();
    }

    match tokio::fs::read(app.paths.web.join("index.html")).await {
        Ok(html) => (
            [
                (header::CONTENT_TYPE, "text/html; charset=utf-8"),
                (header::CACHE_CONTROL, "no-cache"),
            ],
            crate::i18n::page(&String::from_utf8_lossy(&html)),
        )
            .into_response(),
        Err(error) => {
            tracing::error!("No se encuentra la página de la aplicación: {error}");
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                tr!("moderation.desktop.app.thePageOfTheApplicationIsMissing"),
            )
                .into_response()
        }
    }
}

/// The file of the page for a path, never outside its folder.
fn static_file(root: &Path, path: &str) -> Option<PathBuf> {
    let decoded = percent_encoding::percent_decode_str(path)
        .decode_utf8()
        .ok()?;
    let relative = Path::new(decoded.trim_start_matches('/'));
    if relative.as_os_str().is_empty()
        || relative
            .components()
            .any(|c| !matches!(c, Component::Normal(_)))
    {
        return None;
    }
    let file = root.join(relative);
    file.is_file().then_some(file)
}

#[cfg(test)]
mod tests {
    /// axum stops when two routes have the same address: the app wouldn't start.
    #[test]
    fn the_routes_dont_clash() {
        let _: axum::Router = axum::Router::new()
            .merge(crate::updater::routes())
            .merge(crate::server::api::router());
    }
}
