use tauri::Manager;

fn settings_path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("settings.json"))
}

#[tauri::command]
pub fn settings_read(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = settings_path(&app)?;
    match std::fs::read_to_string(&path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

// Flushed before the rename, so a power loss leaves the old file or the new one, never an empty one.
fn write_atomic(path: &std::path::Path, content: &str) -> Result<(), String> {
    use std::io::Write;
    let tmp = path.with_extension("json.tmp");
    let mut file = std::fs::File::create(&tmp).map_err(|e| e.to_string())?;
    file.write_all(content.as_bytes())
        .and_then(|_| file.sync_all())
        .map_err(|e| e.to_string())?;
    drop(file);
    std::fs::rename(&tmp, path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn settings_write(app: tauri::AppHandle, content: String) -> Result<(), String> {
    write_atomic(&settings_path(&app)?, &content)?;
    #[cfg(desktop)]
    crate::fs_scope::allow_settings_content(&app, &content);
    Ok(())
}

fn secrets_path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("secrets.json"))
}

#[tauri::command]
pub fn secrets_read(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = secrets_path(&app)?;
    match std::fs::read_to_string(&path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub fn secrets_write(app: tauri::AppHandle, content: String) -> Result<(), String> {
    write_atomic(&secrets_path(&app)?, &content)
}

// Dev builds keep their own WebView storage, so they mirror it into their own file.
const USER_DATA_FILE: &str = if cfg!(debug_assertions) {
    "user-data.dev.json"
} else {
    "user-data.json"
};

fn user_data_path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(USER_DATA_FILE))
}

// Returned verbatim: the frontend decides what a corrupt file means, so Rust never discards one.
fn read_user_data_file(path: &std::path::Path) -> Result<Option<String>, String> {
    match std::fs::read_to_string(path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

// Durable copy of the localStorage keys listed in src/lib/durable-store.ts, as one JSON object.
#[tauri::command]
pub fn user_data_read(app: tauri::AppHandle) -> Result<Option<String>, String> {
    read_user_data_file(&user_data_path(&app)?)
}

#[tauri::command]
pub fn user_data_write(app: tauri::AppHandle, content: String) -> Result<(), String> {
    write_atomic(&user_data_path(&app)?, &content)
}

#[cfg(all(desktop, feature = "music"))]
pub(crate) fn secret_value(app: &tauri::AppHandle, key: &str) -> Result<Option<String>, String> {
    let Some(content) = secrets_read(app.clone())? else {
        return Ok(None);
    };
    let value =
        serde_json::from_str::<serde_json::Value>(&content).map_err(|error| error.to_string())?;
    Ok(value
        .as_object()
        .and_then(|items| items.get(key))
        .and_then(serde_json::Value::as_str)
        .map(str::to_string))
}

pub fn read_torrents_disabled(app: &tauri::AppHandle) -> bool {
    let Ok(path) = settings_path(app) else {
        return false;
    };
    let Ok(s) = std::fs::read_to_string(&path) else {
        return false;
    };
    parse_torrents_disabled(&s)
}

pub fn read_defer_torrent_engine(app: &tauri::AppHandle) -> bool {
    let Ok(path) = settings_path(app) else {
        return false;
    };
    let Ok(s) = std::fs::read_to_string(&path) else {
        return false;
    };
    parse_bool_flag(&s, "deferTorrentEngine")
}

fn parse_torrents_disabled(json: &str) -> bool {
    parse_bool_flag(json, "torrentsDisabled")
}

fn parse_bool_flag(json: &str, key: &str) -> bool {
    let needle = format!("\"{}\"", key);
    let Some(idx) = json.find(&needle) else {
        return false;
    };
    let rest = &json[idx + needle.len()..];
    let mut chars = rest.chars().peekable();
    while let Some(c) = chars.peek() {
        if c.is_whitespace() || *c == ':' {
            chars.next();
        } else {
            break;
        }
    }
    matches!(chars.next(), Some('t') | Some('T'))
}

#[cfg(test)]
mod tests {
    use super::{read_user_data_file, write_atomic};

    fn temp_dir(name: &str) -> std::path::PathBuf {
        let base = std::env::var_os("HARBOR_TEST_ROOT")
            .map(std::path::PathBuf::from)
            .unwrap_or_else(std::env::temp_dir);
        let dir = base.join(format!("harbor-user-data-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn user_data_missing_file_reads_as_none() {
        let dir = temp_dir("missing");
        assert_eq!(read_user_data_file(&dir.join("user-data.json")), Ok(None));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn user_data_write_then_read_round_trips_and_leaves_no_temp_file() {
        let dir = temp_dir("roundtrip");
        let path = dir.join("user-data.json");
        let content = r#"{"harbor.watchevents.v1.p1":"[{\"id\":\"tt0903747\"}]"}"#;
        write_atomic(&path, content).unwrap();
        write_atomic(&path, content).unwrap();
        assert_eq!(read_user_data_file(&path), Ok(Some(content.to_string())));
        assert!(!path.with_extension("json.tmp").exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn user_data_corrupt_file_is_returned_unchanged_for_the_frontend_to_rebuild() {
        let dir = temp_dir("corrupt");
        let path = dir.join("user-data.json");
        for corrupt in ["", "{\"harbor.watchevents.v1.p1\": \"[{\\\"id", "[1,2]"] {
            std::fs::write(&path, corrupt).unwrap();
            assert_eq!(read_user_data_file(&path), Ok(Some(corrupt.to_string())));
        }
        std::fs::remove_dir_all(dir).unwrap();
    }
}