use crate::paths::settings_path;
use serde_json::{Map, Value};

// Encryption metadata is never reset after an unreadable settings file.
// Rekey now commits metadata and ciphertext together through a journal.
pub fn load_settings() -> Map<String, Value> {
    try_load_settings().expect("Settings could not be read; original files were preserved")
}

pub fn try_load_settings() -> std::io::Result<Map<String, Value>> {
    let _guard = crate::persistence::data_guard()?;
    crate::jsonfile::read_object_checked(&settings_path())
}

pub fn try_save_settings(s: &Map<String, Value>) -> std::io::Result<()> {
    let _guard = crate::persistence::data_guard()?;
    crate::jsonfile::read_object_checked(&settings_path())?;
    let json = serde_json::to_string_pretty(s)?;
    crate::jsonfile::write_atomic(&settings_path(), &json)
}

pub fn get_str(s: &Map<String, Value>, key: &str) -> Option<String> {
    s.get(key).and_then(|v| v.as_str()).map(|v| v.to_string())
}

pub fn get_bool(key: &str, default: bool) -> bool {
    load_settings()
        .get(key)
        .and_then(|v| v.as_bool())
        .unwrap_or(default)
}

pub fn get_i64(key: &str) -> Option<i64> {
    load_settings().get(key).and_then(|v| v.as_i64())
}

/// Reads, mutates and writes the settings in one step (used by modules that
/// keep their own bookkeeping in the file).
pub fn update(f: impl FnOnce(&mut Map<String, Value>)) -> std::io::Result<()> {
    let mut s = try_load_settings()?;
    f(&mut s);
    try_save_settings(&s)
}

/// A read-only snapshot as a Value map (used by status helpers).
pub fn snapshot() -> Map<String, Value> {
    load_settings()
}
