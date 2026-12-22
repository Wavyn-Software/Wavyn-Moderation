//! The database of the app (%APPDATA%\Wavyn-Moderation\Database\application.db, SQLite in WAL mode): the settings,
//! with the tokens of the accounts connected. One connection, used one query at a time.

use std::sync::Mutex;

use rusqlite::Connection;

use super::paths;

static DB: Mutex<Option<Connection>> = Mutex::new(None);

const SCHEMA: &[&str] = &[
    // 0001-initial
    "CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
    "CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        type TEXT NOT NULL,
        category TEXT NOT NULL,
        updated_at INTEGER NOT NULL
    );",
];

fn open() -> rusqlite::Result<Connection> {
    let connection = Connection::open(paths::database().join("application.db"))?;
    connection.pragma_update_and_check(None, "journal_mode", "WAL", |_| Ok(()))?;
    connection.pragma_update(None, "foreign_keys", "ON")?;
    connection.set_prepared_statement_cache_capacity(64);
    Ok(connection)
}

/// Runs `run` with the connection (opened on first use).
pub fn with<R>(run: impl FnOnce(&Connection) -> rusqlite::Result<R>) -> rusqlite::Result<R> {
    let mut guard = DB.lock().unwrap_or_else(|e| e.into_inner());
    if guard.is_none() {
        *guard = Some(open()?);
    }
    run(guard.as_ref().expect("database"))
}

/// Like `with`, with the connection mutable (transactions).
pub fn with_mut<R>(
    run: impl FnOnce(&mut Connection) -> rusqlite::Result<R>,
) -> rusqlite::Result<R> {
    let mut guard = DB.lock().unwrap_or_else(|e| e.into_inner());
    if guard.is_none() {
        *guard = Some(open()?);
    }
    run(guard.as_mut().expect("database"))
}

/// Applies the schema (everything is IF NOT EXISTS).
pub fn init() -> rusqlite::Result<()> {
    with(|db| {
        for sql in SCHEMA {
            db.execute_batch(sql)?;
        }
        Ok(())
    })?;
    tracing::info!("SQLite inicializada.");
    Ok(())
}

/// Closes the connection, folding the WAL into the database.
pub fn close() {
    let mut guard = DB.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(connection) = guard.take() {
        if let Err(e) = connection.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(())) {
            tracing::error!("[Database] Error haciendo checkpoint del WAL: {e}");
        }
        let _ = connection.close();
    }
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}
