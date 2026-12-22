//! The requests to Twitch, Kick and YouTube with the account connected: if the platform rejects the token (401), it is
//! renewed and the request is made again once.

use std::time::Duration;

use reqwest::Method;
use serde_json::Value;

use super::accounts::{self, Credentials};
use super::http;

/// The answer of the platform: its status and its JSON (Null if it has none).
pub struct Answer {
    pub status: u16,
    pub body: Value,
}

impl Answer {
    pub fn ok(&self) -> bool {
        (200..300).contains(&self.status)
    }
}

async fn send_once(
    credentials: &Credentials,
    method: &Method,
    url: &str,
    body: Option<&Value>,
) -> anyhow::Result<Answer> {
    let mut request = http()
        .request(method.clone(), url)
        .bearer_auth(&credentials.access_token)
        .header("Cache-Control", "no-store")
        .timeout(Duration::from_secs(15));
    // Only Twitch (required) and Kick use it.
    if !credentials.client_id.is_empty() {
        request = request.header("Client-Id", &credentials.client_id);
    }
    if let Some(body) = body {
        request = request.json(body);
    }
    let response = request.send().await?;
    let status = response.status().as_u16();
    let text = response.text().await.unwrap_or_default();
    Ok(Answer {
        status,
        body: serde_json::from_str(&text).unwrap_or(Value::Null),
    })
}

pub async fn send(
    platform: &'static str,
    method: Method,
    url: &str,
    body: Option<&Value>,
) -> anyhow::Result<Answer> {
    let credentials = accounts::credentials(platform, None).await?;
    let answer = send_once(&credentials, &method, url, body).await?;
    if answer.status != 401 {
        return Ok(answer);
    }
    let renewed = accounts::credentials(platform, Some(&credentials.access_token)).await?;
    send_once(&renewed, &method, url, body).await
}

/// `url` with those parameters (a parameter can repeat: id=1&id=2). The empty ones are left out.
pub fn with_query(url: &str, query: &[(&str, String)]) -> String {
    let pairs: Vec<(&str, &str)> = query
        .iter()
        .filter(|(_, value)| !value.is_empty())
        .map(|(key, value)| (*key, value.as_str()))
        .collect();
    match reqwest::Url::parse_with_params(url, &pairs) {
        Ok(url) => url.to_string(),
        Err(_) => url.to_string(),
    }
}
