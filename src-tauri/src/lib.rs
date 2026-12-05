#[derive(serde::Serialize)]
struct CachedImage {
    item_id: u32,
    bytes: Vec<u8>,
}

#[derive(serde::Serialize, serde::Deserialize, Clone)]
struct SharedSyncLock {
    app: String,
    pid: u32,
    started_at: u64,
    heartbeat_at: u64,
    phase: String,
}

const SHARED_LOCK_STALE_MS: u64 = 2 * 60 * 1000;

fn now_millis() -> Result<u64, String> {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .map_err(|error| error.to_string())
}

#[cfg(windows)]
fn is_process_running(pid: u32) -> bool {
    if pid == std::process::id() {
        return true;
    }
    unsafe {
        use windows_sys::Win32::Foundation::{CloseHandle, STILL_ACTIVE};
        use windows_sys::Win32::System::Threading::{
            GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
        };

        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return false;
        }

        let mut exit_code = 0;
        let ok = GetExitCodeProcess(handle, &mut exit_code);
        let _ = CloseHandle(handle);
        ok != 0 && exit_code == STILL_ACTIVE as u32
    }
}

#[cfg(not(windows))]
fn is_process_running(pid: u32) -> bool {
    pid == std::process::id()
}

fn shared_data_dir() -> Result<std::path::PathBuf, String> {
    let local_app_data = std::env::var_os("LOCALAPPDATA")
        .map(std::path::PathBuf::from)
        .or_else(|| {
            std::env::var_os("USERPROFILE")
                .map(std::path::PathBuf::from)
                .map(|path| path.join("AppData").join("Local"))
        })
        .ok_or_else(|| "Dossier AppData local introuvable".to_string())?;
    Ok(local_app_data.join("DofusCompanionData"))
}

fn shared_json_path(key: &str) -> Result<std::path::PathBuf, String> {
    if key != "catalog" {
        return Err("Seul le catalogue commun est accessible à CraftPlanner".to_string());
    }
    Ok(shared_data_dir()?.join("catalog").join("catalog.json"))
}

fn shared_image_path(item_id: u32) -> Result<std::path::PathBuf, String> {
    Ok(shared_data_dir()?
        .join("images")
        .join("items")
        .join(format!("{item_id}.png")))
}

fn shared_lock_path() -> Result<std::path::PathBuf, String> {
    Ok(shared_data_dir()?.join("sync.lock"))
}

fn read_lock_file() -> Result<Option<SharedSyncLock>, String> {
    let path = shared_lock_path()?;
    if !path.exists() {
        return Ok(None);
    }
    let text = std::fs::read_to_string(path).map_err(|error| error.to_string())?;
    serde_json::from_str(&text)
        .map(Some)
        .map_err(|error| error.to_string())
}

fn is_lock_fresh(lock: &SharedSyncLock, now: u64) -> bool {
    is_process_running(lock.pid) && now.saturating_sub(lock.heartbeat_at) < SHARED_LOCK_STALE_MS
}

#[tauri::command]
fn read_shared_json(key: String) -> Result<Option<String>, String> {
    let path = shared_json_path(&key)?;
    if !path.exists() {
        return Ok(None);
    }
    std::fs::read_to_string(path)
        .map(Some)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn read_shared_images(item_ids: Vec<u32>) -> Result<Vec<CachedImage>, String> {
    let mut rows = Vec::new();
    for item_id in item_ids {
        let path = shared_image_path(item_id)?;
        if path.exists() {
            rows.push(CachedImage {
                item_id,
                bytes: std::fs::read(path).map_err(|error| error.to_string())?,
            });
        }
    }
    Ok(rows)
}

#[tauri::command]
fn read_shared_sync_lock() -> Result<Option<SharedSyncLock>, String> {
    match read_lock_file()? {
        Some(lock) if is_lock_fresh(&lock, now_millis()?) => Ok(Some(lock)),
        _ => Ok(None),
    }
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://dofusdb.fr/database/") {
        return Err("URL externe non autorisée".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", &url])
            .spawn()
            .map_err(|error| error.to_string())?;
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&url)
            .spawn()
            .map_err(|error| error.to_string())?;
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&url)
            .spawn()
            .map_err(|error| error.to_string())?;
    }

    Ok(())
}

#[tauri::command]
fn read_clipboard() -> Result<String, String> {
    let mut clipboard = arboard::Clipboard::new().map_err(|error| error.to_string())?;
    clipboard.get_text().map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            open_external_url,
            read_clipboard,
            read_shared_json,
            read_shared_images,
            read_shared_sync_lock,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
