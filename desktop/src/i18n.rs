//! The texts of the app in the language of the user, with the same files as the page: the ones of Wavyn-Core
//! (node_modules/@wavyn/core/i18n/locales, a JSON for the common texts and another one for this app). Spanish is the
//! source language and what is shown when a text isn't translated. The logs are always in Spanish.
//!
//! The language is kept in the registry, in the key of the installer (installer/wavyn.nsi), which asks for it and is
//! also the only place the updater can read it from; the setting `application.language` is a copy for the page.

use std::collections::HashMap;
use std::sync::LazyLock;
use std::sync::atomic::{AtomicU8, Ordering};

use winreg::RegKey;
use winreg::enums::HKEY_CURRENT_USER;

use crate::updater::INSTALL_REGISTRY_KEY;

const REGISTRY_VALUE: &str = "Language";

/// The languages (LOCALES of i18n/index.ts), with their files. The first one is the source.
const LANGUAGES: [(&str, [&str; 2]); 2] = [
    (
        "es",
        [
            include_str!("../../node_modules/@wavyn/core/i18n/locales/es/core.json"),
            include_str!("../../node_modules/@wavyn/core/i18n/locales/es/wavyn-moderation.json"),
        ],
    ),
    (
        "en",
        [
            include_str!("../../node_modules/@wavyn/core/i18n/locales/en/core.json"),
            include_str!("../../node_modules/@wavyn/core/i18n/locales/en/wavyn-moderation.json"),
        ],
    ),
];

static MESSAGES: LazyLock<Vec<HashMap<String, String>>> = LazyLock::new(|| {
    LANGUAGES
        .iter()
        .map(|(_, files)| {
            files
                .iter()
                .flat_map(|file| {
                    serde_json::from_str::<HashMap<String, String>>(file).unwrap_or_default()
                })
                .collect()
        })
        .collect()
});

/// The index in LANGUAGES of the current one.
static CURRENT: AtomicU8 = AtomicU8::new(0);

fn index() -> usize {
    usize::from(CURRENT.load(Ordering::Relaxed))
}

/// The code of the current language ("es", "en").
pub fn language() -> &'static str {
    LANGUAGES[index()].0
}

/// Changes the language without keeping it.
pub fn select(code: &str) -> bool {
    let found = LANGUAGES.iter().position(|(language, _)| *language == code);
    if let Some(found) = found {
        CURRENT.store(found as u8, Ordering::Relaxed);
    }
    found.is_some()
}

fn saved() -> Option<String> {
    RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(INSTALL_REGISTRY_KEY)
        .and_then(|key| key.get_value(REGISTRY_VALUE))
        .ok()
}

/// For the window of the installer: the language of the previous installation or the one of Windows, without keeping it.
pub fn load_for_setup() {
    if saved().is_some_and(|code| select(&code)) {
        return;
    }
    let system: String = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Control Panel\International")
        .and_then(|key| key.get_value("LocaleName"))
        .unwrap_or_default();
    if !select(system.split('-').next().unwrap_or_default()) {
        select("en");
    }
}

/// The language chosen when installing or in the settings. The installations from before there were languages don't have
/// it: Spanish is kept, as if it had been chosen.
pub fn load() {
    if !saved().is_some_and(|code| select(&code)) {
        change(LANGUAGES[0].0);
    }
}

/// Changes the language and keeps it for the next time. False if there is no such language.
pub fn change(code: &str) -> bool {
    if !select(code) {
        return false;
    }
    let saved = RegKey::predef(HKEY_CURRENT_USER)
        .create_subkey(INSTALL_REGISTRY_KEY)
        .and_then(|(key, _)| key.set_value(REGISTRY_VALUE, &code));
    if let Err(e) = saved {
        tracing::error!("No se pudo guardar el idioma: {e}");
    }
    true
}

/// The text of a key (use `tr!`).
pub fn text(key: &'static str) -> &'static str {
    MESSAGES[index()]
        .get(key)
        .or_else(|| MESSAGES[0].get(key))
        .map_or(key, String::as_str)
}

/// A text with its `{values}` (use `tr!`).
pub fn fill(text: &str, values: &[(&str, String)]) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find('{') {
        out.push_str(&rest[..start]);
        let tail = &rest[start..];
        let value = tail.find('}').and_then(|end| {
            let (_, value) = values.iter().find(|(name, _)| *name == &tail[1..end])?;
            Some((end, value))
        });
        match value {
            Some((end, value)) => {
                out.push_str(value);
                rest = &tail[end + 1..];
            }
            None => {
                out.push('{');
                rest = &tail[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// A page of the app (setup.html, toolbar.html...): its language and the texts of its `{{keys}}`.
pub fn page(html: &str) -> String {
    let html = html.replacen(
        "<html lang=\"es\"",
        &format!("<html lang=\"{}\"", language()),
        1,
    );
    let mut out = String::with_capacity(html.len());
    let mut rest = html.as_str();
    while let Some(start) = rest.find("{{") {
        let Some(end) = rest[start..].find("}}") else {
            break;
        };
        let key = &rest[start + 2..start + end];
        out.push_str(&rest[..start]);
        match MESSAGES[index()].get(key).or_else(|| MESSAGES[0].get(key)) {
            Some(text) => out.push_str(text),
            None => out.push_str(&rest[start..start + end + 2]),
        }
        rest = &rest[start + end + 2..];
    }
    out.push_str(rest);
    out
}

/// `tr!("key")`, a `&'static str`; with values, `tr!("key", name = value)`, a `String`.
macro_rules! tr {
    ($key:literal $(,)?) => {
        crate::i18n::text($key)
    };
    ($key:literal, $($name:ident = $value:expr),+ $(,)?) => {
        crate::i18n::fill(
            crate::i18n::text($key),
            &[$((stringify!($name), $value.to_string())),+],
        )
    };
}
pub(crate) use tr;

#[cfg(test)]
mod tests {
    use super::*;

    fn sources(folder: &std::path::Path, out: &mut Vec<String>) {
        for entry in std::fs::read_dir(folder).unwrap().flatten() {
            let path = entry.path();
            if path.is_dir() {
                sources(&path, out);
            } else if path.extension().is_some_and(|e| e == "rs" || e == "html") {
                out.push(std::fs::read_to_string(path).unwrap());
            }
        }
    }

    /// The keys after `start`, up to `end`.
    fn keys(source: &str, start: &str, end: char) -> Vec<String> {
        source
            .split(start)
            .skip(1)
            .filter_map(|rest| rest.trim_start().trim_start_matches('"').split(end).next())
            .filter(|key| {
                ["desktop.", "app.desktop.", "moderation.desktop."]
                    .iter()
                    .any(|start| key.starts_with(start))
            })
            .map(String::from)
            .collect()
    }

    #[test]
    fn every_text_is_in_every_language() {
        let mut files = Vec::new();
        for folder in ["src", "../node_modules/@wavyn/core/desktop"] {
            sources(
                &std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(folder),
                &mut files,
            );
        }
        let mut checked = 0;
        for source in &files {
            let texts = keys(source, "tr!(", '"')
                .into_iter()
                .chain(keys(source, "{{", '}'));
            let plurals = keys(source, "tr_count!(", '"')
                .into_iter()
                .flat_map(|key| [format!("{key}_one"), format!("{key}_other")]);
            for key in texts.chain(plurals) {
                for (messages, (language, _)) in MESSAGES.iter().zip(LANGUAGES) {
                    assert!(messages.contains_key(&key), "{key} ({language})");
                }
                checked += 1;
            }
        }
        assert!(checked > 50);
    }

    #[test]
    fn values_are_filled_once() {
        let values = [("a", "{b}".to_string()), ("b", "2".to_string())];
        assert_eq!(fill("{a} {b} {c} {", &values), "{b} 2 {c} {");
    }

    #[test]
    fn pages_get_their_texts() {
        assert_eq!(
            page("<html lang=\"es\"><p>{{desktop.toolbar.home}}</p>{{nothing}}"),
            "<html lang=\"es\"><p>Inicio</p>{{nothing}}"
        );
    }
}
