//! The settings table: key → text value (also the tokens of the accounts connected, which the API never lists).

use rusqlite::{OptionalExtension, params};
use serde::Serialize;

use super::db;

/// The default values, inserted when missing.
const DEFAULTS: &[(&str, &str)] = &[
    (AUTO_START, "false"),
    (AUTO_DOWNLOAD_UPDATES, "false"),
    (UPDATE_ON_START, "false"),
];

/// Downloads the new versions as soon as they are announced; installing them is still up to the user.
pub const AUTO_DOWNLOAD_UPDATES: &str = "application.auto_download_updates";
/// Downloads and installs the new version, if there is one, when the app starts.
pub const UPDATE_ON_START: &str = "application.update_on_start";
pub const AUTO_START: &str = "application.auto_start";
/// The language, for the page: the one that counts is the one of the registry (i18n.rs).
pub const LANGUAGE: &str = "application.language";

#[derive(Serialize)]
pub struct Setting {
    pub key: String,
    pub value: String,
}

pub fn initialize_defaults() -> rusqlite::Result<()> {
    let now = db::now_ms();
    db::with_mut(|db| {
        let transaction = db.transaction()?;
        {
            let mut insert = transaction.prepare_cached(
                "INSERT OR IGNORE INTO settings (key, value, type, category, updated_at) VALUES (?, ?, 'string', 'general', ?)",
            )?;
            for (key, value) in DEFAULTS {
                insert.execute(params![key, value, now])?;
            }
        }
        transaction.commit()
    })
}

pub fn all() -> Vec<Setting> {
    db::with(|db| {
        let mut statement = db.prepare_cached("SELECT key, value FROM settings ORDER BY key")?;
        let rows = statement.query_map([], |row| {
            Ok(Setting {
                key: row.get(0)?,
                value: row.get(1)?,
            })
        })?;
        rows.collect()
    })
    .unwrap_or_else(|e| {
        tracing::error!("[Settings] {e}");
        Vec::new()
    })
}

pub fn get(key: &str) -> Option<String> {
    db::with(|db| {
        db.prepare_cached("SELECT value FROM settings WHERE key = ?")?
            .query_row([key], |row| row.get(0))
            .optional()
    })
    .unwrap_or_else(|e| {
        tracing::error!("[Settings] {e}");
        None
    })
}

/// The value, or None when missing or empty.
pub fn get_non_empty(key: &str) -> Option<String> {
    get(key).filter(|value| !value.is_empty())
}

pub fn set(key: &str, value: &str) -> rusqlite::Result<()> {
    db::with(|db| {
        db.prepare_cached(
            "INSERT INTO settings (key, value, type, category, updated_at) VALUES (?, ?, 'string', 'general', ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, type = excluded.type, category = excluded.category,
             updated_at = excluded.updated_at",
        )?
        .execute(params![key, value, db::now_ms()])?;
        Ok(())
    })
}

pub fn set_logged(key: &str, value: &str) {
    if let Err(e) = set(key, value) {
        tracing::error!("[Settings] No se pudo guardar {key}: {e}");
    }
}

pub fn remove(key: &str) {
    if let Err(e) = db::with(|db| {
        db.prepare_cached("DELETE FROM settings WHERE key = ?")?
            .execute([key])
    }) {
        tracing::error!("[Settings] No se pudo borrar {key}: {e}");
    }
}
