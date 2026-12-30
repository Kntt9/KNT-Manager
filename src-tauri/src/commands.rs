use crate::encryption;
use crate::settings::load_settings;
use crate::state::AppState;
use crate::storage;
use serde_json::{Map, Value};
use tauri::{AppHandle, Manager, State};

#[tauri::command]
pub fn show_main_window(app: tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
    }
}

// ---- settings ----
#[tauri::command]
pub fn settings_load() -> Value {
    let _guard = crate::persistence::data_guard().expect("Storage needs recovery before reading settings");
    let mut s = load_settings();
    for k in ["customKeyEnc", "customKey", "keyVerifier", "_deviceKey"] {
        s.remove(k);
    }
    let key_set = encryption::passphrase_mode();
    s.insert("keySet".into(), Value::Bool(key_set));
    Value::Object(s)
}

#[tauri::command]
pub async fn settings_save(app: AppHandle, data: Map<String, Value>) -> bool {
    account_work(app, move |state| Ok(settings_save_inner(state, data))).await.unwrap_or(false)
}

fn settings_save_inner(state: &AppState, data: Map<String, Value>) -> bool {
    let mut data = data;
    for k in ["customKey", "customKeyEnc", "keyVerifier", "kdfSalt", "_deviceKey", "encSetupDone", "keySet"] {
        data.remove(k);
    }
    let mut s = load_settings();
    s.remove("webhook");
    s.remove("screenshotsEnabled");
    let multi_instance = data.get("multiInstance").cloned();
    let priority = data.get("lowPriorityMultiInstance").and_then(Value::as_bool)
        .filter(|enabled| *enabled != s.get("lowPriorityMultiInstance").and_then(Value::as_bool).unwrap_or(true));
    let protect_sign_in_changed = data.contains_key("protectSignIn") || multi_instance.is_some();
    let antiafk = data.get("antiAfk").cloned();
    let antiafk_interval_changed = data.contains_key("antiAfkInterval") || data.contains_key("antiAfkKey");
    let hide_to_tray = data.get("hideToTray").and_then(|v| v.as_bool());
    for (k, v) in data {
        s.insert(k, v);
    }
    if crate::settings::try_save_settings(&s).is_err() { return false; }
    if let Some(enabled) = priority {
        crate::native::update_priority(state, enabled);
    }
    if let Some(Value::Bool(on)) = multi_instance {
        // Releases/re-acquires the mutex inside the one helper process --
        // toggling this no longer starts or kills anything.
        let app = state.app_handle.clone();
        tauri::async_runtime::spawn(async move {
            let st = app.state::<AppState>();
            crate::native::set_multi_instance(&app, &st, on).await;
        });
    }
    // The sign-in lock only applies while multi-instance is on and instances
    // are running. Re-evaluate it when either toggle changes.
    if protect_sign_in_changed {
        let app = state.app_handle.clone();
        tauri::async_runtime::spawn(async move {
            let st = app.state::<AppState>();
            crate::native::sync_sign_in_protection(&app, &st).await;
        });
    }
    if let Some(Value::Bool(on)) = antiafk {
        let app = state.app_handle.clone();
        if on {
            tauri::async_runtime::spawn(async move {
                let st = app.state::<AppState>();
                crate::native::start_antiafk(&app, &st).await;
            });
        } else {
            crate::native::stop_antiafk(&state);
        }
    } else if antiafk_interval_changed
        && state.antiafk_on.load(std::sync::atomic::Ordering::SeqCst)
    {
        // Re-arm at the new interval/key. start_antiafk replaces the helper's
        // existing anti-AFK thread, so no explicit stop is needed first.
        let app = state.app_handle.clone();
        tauri::async_runtime::spawn(async move {
            let st = app.state::<AppState>();
            crate::native::start_antiafk(&app, &st).await;
        });
    }
    if let Some(on) = hide_to_tray {
        let app = state.app_handle.clone();
        crate::tray::apply_setting(&app, on);
    }
    true
}

// ---- encryption ----
#[tauri::command]
pub fn enc_status(state: State<AppState>) -> Value {
    if !encryption::passphrase_mode() {
        return serde_json::json!({ "mode": "setup" });
    }
    let unlocked = state.session_pass.lock().unwrap().is_some();
    serde_json::json!({ "mode": if unlocked { "unlocked" } else { "locked" } })
}

#[tauri::command]
pub async fn enc_unlock(app: AppHandle, pass: String) -> Value {
    match account_work(app, move |state| Ok(encryption::unlock_session(state, &pass))).await {
        Ok(ok) => serde_json::json!({ "ok": ok }),
        Err(error) => serde_json::json!({ "ok": false, "error": error }),
    }
}

#[tauri::command]
pub async fn enc_set_key(app: AppHandle, pass: Option<String>) -> Value {
    match account_work(app, move |state| encryption::set_key(state, pass)).await {
        Ok(()) => serde_json::json!({ "ok": true }),
        Err(error) => serde_json::json!({ "ok": false, "error": error }),
    }
}

#[tauri::command]
pub async fn multiinstance_status(state: State<'_, AppState>) -> Result<Value, ()> {
    // Defaults on, matching the startup path in lib.rs -- only an explicit
    // false counts as off. These two used to disagree (false here, true
    // there), so on a fresh install the toggle read "off" while the helper was
    // already holding the mutex.
    let enabled = load_settings()
        .get("multiInstance")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    // "active" now means the one helper is up AND actually holding the mutex,
    // which is a stronger (and more honest) signal than "a child exists".
    let active = crate::helper::is_holding_mutex(&state).await;
    Ok(serde_json::json!({ "enabled": enabled, "active": active }))
}

#[tauri::command]
pub fn antiafk_status(state: State<AppState>) -> Value {
    let enabled = load_settings()
        .get("antiAfk")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let active = state.antiafk_on.load(std::sync::atomic::Ordering::SeqCst);
    serde_json::json!({ "enabled": enabled, "active": active })
}

// ---- bandwidth (upload limit as a Windows QoS policy) ----
#[tauri::command]
pub fn bandwidth_status() -> Value {
    crate::bandwidth::status()
}

#[tauri::command]
pub async fn bandwidth_apply(on: bool, kbps: f64) -> Value {
    crate::bandwidth::apply(on, kbps).await
}

// ---- accounts ----
async fn account_work<T, F>(app: AppHandle, operation: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(&AppState) -> Result<T, String> + Send + 'static,
{
    let lock = app.state::<AppState>().accounts_io_lock.clone();
    crate::account_worker::run(lock, move || {
        let _guard = crate::persistence::data_guard().map_err(|error| error.to_string())?;
        let state = app.state::<AppState>();
        operation(&state)
    })
    .await
}

#[tauri::command]
pub async fn accounts_load(app: AppHandle) -> Result<Vec<Value>, String> {
    account_work(app, |state| Ok(storage::load_accounts(state))).await
}

#[tauri::command]
pub async fn accounts_add(app: AppHandle, account: Map<String, Value>) -> Result<Value, String> {
    account_work(app, move |state| {
        let mut accounts = storage::load_accounts(state);
        let mut a = Value::Object(account);
        a["id"] = Value::String(uuid::Uuid::new_v4().to_string());
        a["createdAt"] = Value::String(chrono::Utc::now().to_rfc3339());
        a["lastUsed"] = Value::Null;
        accounts.push(a.clone());
        storage::save_accounts(state, accounts)?;
        Ok(a)
    })
    .await
}

// Drops the in-memory tracking for an account that is being removed from the
// active list, so watch_tick stops polling it and kill commands stop seeing it.
fn drop_account_bookkeeping(state: &AppState, id: &str) {
    state.account_pids.lock().unwrap().remove(id);
    state.watched_accounts.lock().unwrap().remove(id);
    state.miss_counts.lock().unwrap().remove(id);
    state.auto_relaunch_history.lock().unwrap().remove(id);
}

// Soft delete: the record is flagged trashed instead of erased, and can be
// brought back from the trash UI. Kept as the same command name so existing
// renderer call sites didn't have to change.
#[tauri::command]
pub async fn accounts_remove(app: AppHandle, id: String) -> Result<bool, String> {
    account_work(app, move |state| {
        let removed = storage::soft_delete_account(state, &id)?;
        drop_account_bookkeeping(state, &id);
        Ok(removed)
    })
    .await
}

#[tauri::command]
pub async fn accounts_restore(app: AppHandle, id: String) -> Result<bool, String> {
    account_work(app, move |state| storage::restore_account(state, &id)).await
}

#[tauri::command]
pub async fn accounts_purge(app: AppHandle, id: String) -> Result<bool, String> {
    account_work(app, move |state| {
        let removed = storage::purge_account(state, &id)?;
        drop_account_bookkeeping(state, &id);
        Ok(removed)
    })
    .await
}

#[tauri::command]
pub async fn accounts_empty_trash(app: AppHandle) -> Result<u32, String> {
    account_work(app, |state| {
        let removed = storage::empty_trash(state)?;
        for id in &removed {
            drop_account_bookkeeping(state, id);
        }
        Ok(removed.len() as u32)
    })
    .await
}

#[tauri::command]
pub async fn accounts_update(
    app: AppHandle,
    id: String,
    data: Map<String, Value>,
) -> Result<Option<Value>, String> {
    account_work(app, move |state| {
        let mut accounts = storage::load_accounts(state);
        let idx = accounts
            .iter()
            .position(|a| a.get("id").and_then(|v| v.as_str()) == Some(id.as_str()));
        match idx {
            Some(i) => {
                if let Value::Object(existing) = &mut accounts[i] {
                    for (k, v) in data {
                        existing.insert(k, v);
                    }
                }
                let updated = accounts[i].clone();
                storage::save_accounts(state, accounts)?;
                Ok(Some(updated))
            }
            None => Ok(None),
        }
    })
    .await
}

#[tauri::command]
pub async fn accounts_reorder(app: AppHandle, ids: Vec<String>) -> Result<bool, String> {
    account_work(app, move |state| {
        let accounts = storage::load_accounts(state);
        let mut reordered: Vec<Value> = Vec::new();
        for id in &ids {
            if let Some(a) = accounts
                .iter()
                .find(|a| a.get("id").and_then(|v| v.as_str()) == Some(id.as_str()))
            {
                reordered.push(a.clone());
            }
        }
        let rest: Vec<Value> = accounts
            .into_iter()
            .filter(|a| {
                let aid = a.get("id").and_then(|v| v.as_str()).unwrap_or("");
                !ids.iter().any(|id| id == aid)
            })
            .collect();
        reordered.extend(rest);
        storage::save_accounts(state, reordered)?;
        Ok(true)
    })
    .await
}

// ---- packages ----
#[tauri::command]
pub fn packages_load() -> Vec<Value> {
    storage::load_packages()
}
#[tauri::command]
pub fn packages_save(packages: Vec<Value>) -> bool {
    storage::save_packages(&packages).is_ok()
}

// ---- generated-account history ----
#[tauri::command]
pub async fn genhistory_clear(app: AppHandle) -> bool {
    account_work(app, |_| storage::write_json_array(&crate::paths::genhistory_path(), &[]).map_err(|error| error.to_string())).await.is_ok()
}

// ---- fflags / fps ----
#[tauri::command]
pub fn fflag_read() -> Value {
    let Some(path) = crate::native::get_fflag_path() else {
        return Value::Null;
    };
    match std::fs::read_to_string(path) {
        Ok(data) => serde_json::from_str(&data).unwrap_or(Value::Null),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Value::Object(Map::new()),
        Err(_) => Value::Null,
    }
}

#[tauri::command]
pub fn fflag_write(flags: Value) -> bool {
    let Some(p) = crate::native::get_fflag_path() else {
        return false;
    };
    if let Some(parent) = p.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    std::fs::write(
        &p,
        serde_json::to_string_pretty(&flags).unwrap_or_else(|_| "{}".into()),
    )
    .is_ok()
}

// Compiled once instead of on every read/write. The patterns are constants,
// so Regex::new can't fail on them -- doing it per call just re-paid the
// compile and kept an unwrap in the path for no reason.
static FPS_CAP_RE: once_cell::sync::Lazy<regex::Regex> = once_cell::sync::Lazy::new(|| {
    regex::Regex::new(r#"(?i)<int\s+name="FramerateCap"\s*>(\d+)</int>"#).unwrap()
});
static FPS_CAP_REPLACE_RE: once_cell::sync::Lazy<regex::Regex> = once_cell::sync::Lazy::new(|| {
    regex::Regex::new(r#"(?i)<int\s+name="FramerateCap"\s*>\d+</int>"#).unwrap()
});
static CLOSING_ITEM_RE: once_cell::sync::Lazy<regex::Regex> =
    once_cell::sync::Lazy::new(|| regex::Regex::new(r"</Item>").unwrap());

fn global_settings_path() -> std::path::PathBuf {
    let home = std::env::var("USERPROFILE").unwrap_or_default();
    std::path::PathBuf::from(home)
        .join("AppData")
        .join("Local")
        .join("Roblox")
        .join("GlobalBasicSettings_13.xml")
}

#[tauri::command]
pub fn fps_read() -> i64 {
    let p = global_settings_path();
    let Ok(xml) = std::fs::read_to_string(&p) else {
        return 60;
    };
    FPS_CAP_RE
        .captures(&xml)
        .and_then(|c| c[1].parse::<i64>().ok())
        .unwrap_or(60)
}

#[tauri::command]
pub fn fps_write(cap: f64) -> Value {
    let p = global_settings_path();
    let Ok(xml) = std::fs::read_to_string(&p) else {
        return serde_json::json!({ "ok": false, "error": "GlobalBasicSettings_13.xml not found - launch Roblox once to create it." });
    };
    let raw = cap.round().max(0.0) as i64;
    let value = if raw == 0 { 9999 } else { raw };
    let new_xml = if FPS_CAP_REPLACE_RE.is_match(&xml) {
        FPS_CAP_REPLACE_RE
            .replace(&xml, format!(r#"<int name="FramerateCap">{}</int>"#, value))
            .to_string()
    } else {
        CLOSING_ITEM_RE.replace(
            &xml,
            format!("\t\t<int name=\"FramerateCap\">{}</int>\n</Item>", value),
        )
        .to_string()
    };
    if !FPS_CAP_RE.is_match(&new_xml) {
        return serde_json::json!({ "ok": false, "error": "Invalid GlobalBasicSettings_13.xml" });
    }
    // Some bootstrappers mark this file read-only for their own FPS
    // unlocker -- clear it so our write isn't silently blocked.
    if let Ok(meta) = std::fs::metadata(&p) {
        let mut perms = meta.permissions();
        if perms.readonly() {
            perms.set_readonly(false);
            let _ = std::fs::set_permissions(&p, perms);
        }
    }
    if std::fs::write(&p, new_xml).is_err() {
        return serde_json::json!({ "ok": false, "error": "Failed to write GlobalBasicSettings_13.xml (file may be locked by another app)" });
    }
    serde_json::json!({ "ok": true })
}

// ---- roblox process / launch ----
#[tauri::command]
pub async fn roblox_get_version(
    app: AppHandle,
    state: State<'_, AppState>,
    channel: Option<String>,
) -> Result<Option<String>, ()> {
    // One retry -- covers a transient blip (CDN hiccup, brief DNS failure)
    // instead of leaving the badge stuck on "Not detected" until next launch.
    match crate::roblox_api::get_roblox_version(&state, channel.as_deref()).await {
        Ok(v) => Ok(Some(v)),
        Err(_) => {
            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            match crate::roblox_api::get_roblox_version(&state, channel.as_deref()).await {
                Ok(v) => Ok(Some(v)),
                Err(e) => {
                    crate::native::emit_log(&app, "warn", "system", &format!("Could not fetch latest Roblox version: {e}"), None);
                    Ok(None)
                }
            }
        }
    }
}

#[tauri::command]
pub async fn roblox_validate_cookie(
    state: State<'_, AppState>,
    cookie: String,
) -> Result<Value, ()> {
    let info = crate::roblox_api::fetch_user_info(&state, &cookie).await;
    Ok(
        serde_json::json!({ "ok": info.ok, "status": info.status, "username": info.username, "userId": info.user_id, "reason": info.reason, "challenged": info.challenged }),
    )
}

#[tauri::command]
pub async fn roblox_set_volume(
    app: AppHandle,
    state: State<'_, AppState>,
    percent: f64,
) -> Result<Value, ()> {
    Ok(crate::native::set_roblox_volume(&app, &state, percent).await)
}

#[tauri::command]
pub async fn roblox_kill_all(app: AppHandle, state: State<'_, AppState>) -> Result<Value, ()> {
    let accounts = storage::load_accounts(&state);
    let running_names: Vec<String> = state
        .watched_accounts
        .lock()
        .unwrap()
        .keys()
        .map(|id| {
            accounts
                .iter()
                .find(|a| a.get("id").and_then(|v| v.as_str()) == Some(id.as_str()))
                .and_then(|a| a.get("username"))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .unwrap_or_else(|| id.clone())
        })
        .collect();
    let count = state.watched_accounts.lock().unwrap().len();
    crate::native::emit_log(
        &app,
        "warn",
        "kill",
        &format!(
            "Killing Roblox instances launched by KNT Manager ({} running: {})",
            count,
            if running_names.is_empty() {
                "none".into()
            } else {
                running_names.join(", ")
            }
        ),
        Some(serde_json::json!({ "count": count, "accounts": running_names })),
    );
    Ok(crate::native::kill_all_roblox(&app, &state).await)
}

#[tauri::command]
pub async fn roblox_kill_one(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<Value, ()> {
    let accounts = storage::load_accounts(&state);
    let acct = accounts
        .iter()
        .find(|a| a.get("id").and_then(|v| v.as_str()) == Some(id.as_str()))
        .cloned()
        .unwrap_or(Value::Null);
    let username = acct
        .get("username")
        .and_then(|v| v.as_str())
        .unwrap_or(&id)
        .to_string();
    let user_id = acct.get("userId").and_then(|v| v.as_str());
    // Log the attempt BEFORE the kill so the user sees it immediately.
    crate::native::emit_log(
        &app,
        "warn",
        "kill",
        &format!("Killing Roblox instance for {}...", username),
        Some(
            serde_json::json!({ "accountId": id, "username": username, "userId": user_id }),
        ),
    );
    let result = crate::native::kill_account_roblox(&app, &state, &id).await;
    // Log the outcome AFTER the kill.
    let ok = result.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
    crate::native::emit_log(
        &app,
        if ok { "ok" } else { "err" },
        "kill",
        &format!(
            "{} for {}",
            if ok { "Killed" } else { "Kill failed" },
            username
        ),
        Some(serde_json::json!({ "accountId": id, "username": username, "userId": user_id })),
    );
    Ok(result)
}

#[tauri::command]
pub async fn roblox_running_count(app: AppHandle, state: State<'_, AppState>) -> Result<u32, ()> {
    Ok(crate::native::count_roblox_processes(&app, &state).await)
}

// Polled by the frontend to self-heal card state if a push event is missed.
// Returns [{ id, startedAt }] where startedAt (ms epoch) is the real moment
// the instance began: the process creation time when it can be read (survives
// app restarts via instances.json), otherwise the known launch time
// (ready_at minus the launch grace window).
#[tauri::command]
pub async fn roblox_watched_ids(state: State<'_, AppState>) -> Result<Vec<serde_json::Value>, ()> {
    let watched = state.watched_accounts.lock().unwrap();
    let pids = state.account_pids.lock().unwrap();
    let mut out = Vec::with_capacity(watched.len());
    for (id, ready_at) in watched.iter() {
        let mut started_at = ready_at - crate::native::LAUNCH_DELAY_MS;
        if let Some(pid) = pids.get(id) {
            if let Some(ft) = crate::native::process_start_time(*pid) {
                // FILETIME (100ns since 1601-01-01) -> ms since Unix epoch.
                let epoch_ms = (ft / 10_000) as i64 - 116_444_736_00000i64;
                if epoch_ms > 0 {
                    started_at = epoch_ms;
                }
            }
        }
        out.push(serde_json::json!({ "id": id, "startedAt": started_at }));
    }
    Ok(out)
}

#[tauri::command]
pub async fn roblox_sync_instances(app: AppHandle, state: State<'_, AppState>) -> Result<u32, ()> {
    crate::native::sync_running_instances(&app, &state).await
}

// Accounts whose game went to the Roblox "home" (tray) — game process died
// but a hidden launcher window is still around. The UI shows these amber.
#[tauri::command]
pub fn roblox_home_ids(state: State<'_, AppState>) -> Vec<String> {
    state
        .home_accounts
        .lock()
        .unwrap()
        .iter()
        .cloned()
        .collect()
}

// Closes the shared Roblox "home" (tray) launcher and clears every amber badge.
#[tauri::command]
pub async fn roblox_kill_home(app: AppHandle, state: State<'_, AppState>) -> Result<Value, ()> {
    Ok(crate::native::kill_home_roblox(&app, &state).await)
}

// Tiles the windows of the KNT-managed instances into a grid.
#[tauri::command]
pub async fn roblox_arrange_windows(app: AppHandle, state: State<'_, AppState>) -> Result<Value, ()> {
    crate::native::arrange_roblox_windows(&app, &state, 4).await;
    Ok(serde_json::json!({ "ok": true }))
}

// Auto layout: line the running clients' windows up small in rows, or put them
// back where they were. `options` is omitted for the undo call.
#[tauri::command]
pub async fn roblox_layout(
    app: AppHandle,
    state: State<'_, AppState>,
    on: bool,
    options: Option<crate::layout::LayoutOptions>,
) -> Result<Value, ()> {
    Ok(crate::layout::layout(&app, &state, on, options.unwrap_or_default()).await)
}

#[tauri::command]
pub async fn roblox_trim_memory(app: AppHandle, state: State<'_, AppState>, automatic: Option<bool>) -> Result<Value, ()> {
    Ok(crate::native::trim_roblox_memory(&app, &state, automatic.unwrap_or(false)).await)
}

#[tauri::command]
pub async fn roblox_trim_account_memory(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<Value, ()> {
    Ok(crate::native::trim_account_memory(&app, &state, &id).await)
}

// Hides (headless) or unhides every running client whose window isn't
// pinned. Returns the account ids that changed.
#[tauri::command]
pub async fn roblox_hide_all(
    app: AppHandle,
    state: State<'_, AppState>,
    hide: bool,
) -> Result<Vec<String>, String> {
    let running: Vec<(String, u32)> = state
        .account_pids
        .lock()
        .unwrap()
        .iter()
        .map(|(id, pid)| (id.clone(), *pid))
        .collect();
    let mut changed = Vec::new();
    for (id, pid) in running {
        let cmd = format!("winmode|{pid}|{}", if hide { "hide" } else { "unhide" });
        let done = crate::helper::call(&app, &state, &cmd, crate::helper::DEFAULT_TIMEOUT)
            .await
            .map(|r| r.trim() == "1")
            .unwrap_or(false);
        if done {
            use tauri::Emitter;
            let _ = app.emit("roblox:hidden", serde_json::json!({ "id": id, "hidden": hide }));
            changed.push(id);
        }
    }
    Ok(changed)
}

#[tauri::command]
pub fn roblox_set_account_priority(state: State<AppState>, id: String, priority: String) -> Value {
    crate::native::set_account_priority(&state, &id, &priority)
}

#[tauri::command]
pub async fn roblox_get_game_name(
    state: State<'_, AppState>,
    place_id_or_target: String,
    cookie: String,
) -> Result<Option<String>, ()> {
    Ok(crate::roblox_api::get_game_name(&state, &place_id_or_target, &cookie).await)
}

// Public thumbnail references from the server browser, never account credentials.
#[tauri::command]
pub async fn server_portraits(
    state: State<'_, AppState>,
    portraits: Vec<String>,
) -> Result<Value, String> {
    use crate::request_policy::RobloxRequest;
    if portraits.is_empty() || portraits.len() > 36 ||
        portraits.iter().any(|id| id.is_empty() || id.len() > 1024 || !id.is_ascii()) {
        return Err("Invalid portrait batch".into());
    }
    let batch: Vec<Value> = portraits.iter().enumerate().map(|(index, reference)| {
        serde_json::json!({
            "requestId": index.to_string(), "type": "AvatarHeadShot",
            "token": reference, "size": "48x48", "format": "Png", "isCircular": false
        })
    }).collect();
    let response = state.http_no_redirect
        .post("https://thumbnails.roblox.com/v1/batch")
        .json(&batch)
        .send_roblox(&state.roblox_requests, None)
        .await
        .map_err(|_| "Portraits unavailable".to_string())?;
    if !response.status().is_success() {
        return Err("Portraits unavailable".into());
    }
    let json = response.json::<Value>().await?;
    let mut urls = vec![Value::Null; batch.len()];
    if let Some(items) = json["data"].as_array() {
        for item in items {
            let index = item["requestId"].as_str().and_then(|id| id.parse::<usize>().ok());
            if let Some(slot) = index.and_then(|i| urls.get_mut(i)) {
                if item["state"] == "Completed" {
                    *slot = item["imageUrl"].clone();
                }
            }
        }
    }
    Ok(Value::Array(urls))
}


#[tauri::command]
pub async fn roblox_get_json(state: State<'_, AppState>, url: String) -> Result<Value, String> {
    crate::roblox_api::get_json_public(&state, &url).await
}

#[tauri::command]
pub async fn roblox_get_json_auth(
    state: State<'_, AppState>,
    url: String,
    cookie: String,
) -> Result<Value, String> {
    crate::roblox_api::get_json_auth(&state, &url, &cookie).await
}

// Resolves a username to a "placeId:jobId" target string, which the launch
// path already understands as "join this exact running server".
#[tauri::command]
pub async fn weao_get_exploits(state: State<'_, AppState>) -> Result<Value, String> {
    crate::roblox_api::get_weao_data(&state).await
}

#[tauri::command]
pub async fn roblox_follow_user(
    state: State<'_, AppState>,
    cookie: String,
    username: String,
) -> Result<Value, String> {
    crate::roblox_api::follow_user_target(&state, &cookie, &username).await
}


#[tauri::command]
pub async fn roblox_launch(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    cookie: String,
    target: Option<String>,
) -> Result<Value, ()> {
    // Registered before queueing on launch_lock so a launch still waiting its
    // turn behind another one can be cancelled as well.
    let cancel = crate::native::register_launch(&state, &id);
    let _guard = state.launch_lock.lock().await;
    if cancel.load(std::sync::atomic::Ordering::SeqCst) {
        crate::native::finish_launch(&state, &id);
        return Ok(serde_json::json!({ "success": false, "cancelled": true, "error": "Launch cancelled" }));
    }
    let result =
        crate::native::do_launch(&app, &state, &id, &cookie, target.as_deref().unwrap_or("")).await;
    crate::native::finish_launch(&state, &id);
    Ok(result)
}

#[tauri::command]
pub fn roblox_launch_cancel(state: State<AppState>, id: String) -> Value {
    serde_json::json!({ "ok": crate::native::cancel_launch(&state, &id) })
}

// ---- browser login ----
// `username` + `password` are optional: when the dialog has both filled, the
// Roblox login window opens with them already typed in. They stay in memory
// for this call only -- the account is still created from the cookie.
#[tauri::command]
pub async fn roblox_open_login(
    app: AppHandle,
    state: State<'_, AppState>,
    username: Option<String>,
    password: Option<String>,
) -> Result<Value, ()> {
    let credentials = match (username, password) {
        (Some(u), Some(p)) if !u.trim().is_empty() && !p.is_empty() => {
            Some(crate::login::LoginCredentials {
                username: u.trim().to_string(),
                password: p,
            })
        }
        _ => None,
    };
    let r = crate::login::open_login(&app, &state, credentials).await;
    Ok(
        serde_json::json!({ "success": r.success, "cookie": r.cookie, "username": r.username, "userId": r.user_id, "error": r.error }),
    )
}

#[tauri::command]
pub fn login_cancel(state: State<AppState>) {
    crate::login::cancel_login(&state);
}

// ---- manual signup (Generator tab: "Create account manually") ----
// Opens the official Roblox signup page with the generated username, password
// and a random birthday (generated at autofill time) filled in automatically.
// Returns the new account's session when the user finishes creating it.
#[tauri::command]
pub async fn open_signup(
    app: AppHandle,
    state: State<'_, AppState>,
    username: String,
    password: String,
) -> Result<Value, ()> {
    let r = crate::signup::open_signup_window(&app, &state, &username, &password).await;
    Ok(serde_json::json!({
        "success": r.success,
        "cookie": r.cookie,
        "username": r.username,
        "userId": r.user_id,
        "closed": r.closed,
        "error": r.error
    }))
}

#[tauri::command]
pub async fn roblox_open_account_browser(
    app: AppHandle,
    state: State<'_, AppState>,
    cookie: String,
) -> Result<Value, ()> {
    match crate::login::open_account_in_browser(&app, &state, &cookie).await {
        Ok(()) => Ok(serde_json::json!({ "ok": true })),
        Err(e) => Ok(serde_json::json!({ "ok": false, "error": e })),
    }
}

// ---- tracking (screenshots -> Discord webhook) ----
#[tauri::command]
pub async fn tracking_capture_preview(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<Value, ()> {
    match crate::tracking::capture_preview_b64(&app, &state, &id).await {
        Ok(b64) => Ok(serde_json::json!({ "ok": true, "dataUrl": format!("data:image/png;base64,{}", b64) })),
        Err(e) => Ok(serde_json::json!({ "ok": false, "error": e })),
    }
}

// Lets the UI reject a bad URL as it's typed instead of silently failing on
// the next capture. The backend check in capture_and_send is the real gate.
#[tauri::command]
pub fn tracking_validate_webhook(url: String) -> Value {
    match crate::tracking::validate_webhook_url(&url) {
        Ok(()) => serde_json::json!({ "ok": true }),
        Err(e) => serde_json::json!({ "ok": false, "error": e }),
    }
}

fn parse_region(region: &Value) -> Option<(f64, f64, f64, f64)> {
    Some((region.get("x")?.as_f64()?, region.get("y")?.as_f64()?, region.get("w")?.as_f64()?, region.get("h")?.as_f64()?))
}

#[tauri::command]
pub async fn tracking_capture_and_send(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    username: String,
    webhook_url: String,
    regions: Option<Vec<Value>>,
) -> Result<Value, ()> {
    let crops: Vec<(f64, f64, f64, f64)> = regions.unwrap_or_default().iter().filter_map(parse_region).collect();
    match crate::tracking::capture_and_send(&app, &state, &id, &username, &webhook_url, crops).await {
        Ok(()) => Ok(serde_json::json!({ "ok": true })),
        Err(e) => Ok(serde_json::json!({ "ok": false, "error": e })),
    }
}

// Full reset from the lock screen -- stops the helper first and waits for it
// to actually exit (it holds its own exe file open, which would otherwise
// make deleting the folder fail on Windows), wipes the entire app-data
// folder, then clears the in-memory state that would otherwise still point
// at it. The frontend only reloads the webview afterwards, not the Rust
// process, so the helper has to be brought back up here.
#[tauri::command]
pub async fn clear_app_data(app: AppHandle, state: State<'_, AppState>) -> Result<Value, ()> {
    crate::native::stop_all_native_helpers(&state).await;
    let dir = crate::paths::app_data_dir();
    let reset_app = app.clone();
    // Preserve the backups folder: a full reset should never delete the
    // user's safety net. Deletes everything else entry by entry.
    let result = tokio::task::spawn_blocking(move || -> std::io::Result<()> {
        let _guard = crate::persistence::data_guard()?;
        let rd = match std::fs::read_dir(&dir) {
            Ok(rd) => rd,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(e) => return Err(e),
        };
        for entry in rd.flatten() {
            let p = entry.path();
            if let Some(name) = p.file_name().and_then(|s| s.to_str()) {
                if name.eq_ignore_ascii_case("backups") {
                    continue;
                }
            }
            if p.is_dir() {
                let _ = std::fs::remove_dir_all(&p);
            } else {
                let _ = std::fs::remove_file(&p);
            }
        }
        crate::native::reset_state_for_wipe(&reset_app.state::<AppState>());
        Ok(())
    })
    .await;
    // Re-extracts the embedded helper into the now-empty folder and starts
    // exactly one again, holding the mutex as before.
    crate::native::start_mutex_holder(&app, &state).await;
    match result {
        Ok(Ok(())) => Ok(serde_json::json!({ "ok": true })),
        Ok(Err(e)) => Ok(serde_json::json!({ "ok": false, "error": e.to_string() })),
        Err(e) => Ok(serde_json::json!({ "ok": false, "error": e.to_string() })),
    }
}

// ---- backup ----
#[tauri::command]
pub async fn backup_create(
    app: AppHandle,
    state: State<'_, AppState>,
    password: String,
) -> Result<Value, ()> {
    Ok(crate::backup::create_backup(&app, &state, password).await)
}

#[tauri::command]
pub async fn backup_restore(
    app: AppHandle,
    state: State<'_, AppState>,
    password: String,
) -> Result<Value, ()> {
    Ok(crate::backup::restore_backup(&app, &state, password).await)
}

#[tauri::command]
pub async fn backup_auto_create(
    app: AppHandle,
    state: State<'_, AppState>,
    password: String,
    keep: i64,
) -> Result<Value, ()> {
    Ok(crate::backup::auto_create_backup(&app, &state, &password, keep).await)
}

#[tauri::command]
pub fn backup_list() -> Value {
    crate::backup::list_backups()
}

#[tauri::command]
pub fn backup_delete(name: String) -> Value {
    crate::backup::delete_backup(&name)
}

#[tauri::command]
pub async fn backup_restore_path(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    password: String,
) -> Result<Value, ()> {
    Ok(crate::backup::restore_backup_path(&app, &state, path, password).await)
}

#[tauri::command]
pub fn backup_auto_password() -> Value {
    crate::backup::ensure_auto_password()
}

// ---- background image ----
#[tauri::command]
pub async fn background_pick(app: AppHandle) -> Result<Value, ()> {
    use tauri_plugin_dialog::DialogExt;
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<tauri_plugin_dialog::FilePath>>();
    app.dialog()
        .file()
        .set_title("Choose background image")
        .add_filter("Image", &["png", "jpg", "jpeg", "webp", "gif", "bmp"])
        .pick_file(move |file| {
            let _ = tx.send(file);
        });
    let picked = match rx.await {
        Ok(p) => p,
        Err(_) => return Ok(serde_json::json!({ "ok": false, "error": "Could not open file dialog" })),
    };
    let Some(file) = picked else {
        return Ok(serde_json::json!({ "ok": false, "canceled": true }));
    };
    let path = match file {
        tauri_plugin_dialog::FilePath::Path(p) => p,
        _ => return Ok(serde_json::json!({ "ok": false, "error": "Unsupported path" })),
    };
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("png")
        .to_ascii_lowercase();

    if !matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp") {
        return Ok(serde_json::json!({ "ok": false }));
    }
    if path.metadata().is_ok_and(|m| m.len() > 10 * 1024 * 1024) {
        return Ok(serde_json::json!({ "ok": false, "tooLarge": true }));
    }
    // Alternate slots so a failed decode or settings write preserves the selected file.
    let settings = crate::settings::load_settings();
    let current = settings.get("backgroundImage").and_then(Value::as_str).unwrap_or("");
    let slot = if current.starts_with("background.") { "background-next" } else { "background" };
    let name = format!("{slot}.{ext}");
    let dest = crate::paths::app_data_dir().join(&name);
    if path.canonicalize().ok().is_some_and(|p| Some(p) == dest.canonicalize().ok()) {
        return Ok(read_background_file(name));
    }
    let dest_for_copy = dest.clone();
    let copy_res = tokio::task::spawn_blocking(move || std::fs::copy(&path, &dest_for_copy).map(|_| ())).await;
    match copy_res {
        Ok(Ok(())) => Ok(read_background_file(name)),
        Ok(Err(e)) => Ok(serde_json::json!({ "ok": false, "error": e.to_string() })),
        Err(e) => Ok(serde_json::json!({ "ok": false, "error": e.to_string() })),
    }
}

#[tauri::command]
pub fn background_read() -> Value {
    let s = crate::settings::load_settings();
    let file = s
        .get("backgroundImage")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    if file.is_empty() {
        return serde_json::json!({ "ok": true, "dataUrl": "", "file": "" });
    }
    read_background_file(file)
}

fn read_background_file(file: String) -> Value {
    let valid = file.split_once('.').is_some_and(|(slot, ext)| {
        matches!(slot, "background" | "background-next")
            && matches!(ext, "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp")
    });
    if !valid {
        return serde_json::json!({ "ok": false, "error": "Invalid background file name" });
    }
    let path = crate::paths::app_data_dir().join(&file);
    let bytes = match std::fs::read(&path) {
        Ok(b) => b,
        Err(e) => return serde_json::json!({ "ok": false, "error": e.to_string(), "file": file }),
    };
    let mime = match path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("png")
        .to_ascii_lowercase()
        .as_str()
    {
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        _ => "image/png",
    };
    use base64::Engine as _;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    serde_json::json!({ "ok": true, "dataUrl": format!("data:{};base64,{}", mime, b64), "file": file })
}

#[tauri::command]
pub fn background_clear() -> Value {
    let dir = crate::paths::app_data_dir();
    for slot in ["background", "background-next"] {
        for ext in ["png", "jpg", "jpeg", "webp", "gif", "bmp"] {
            if let Err(error) = std::fs::remove_file(dir.join(format!("{slot}.{ext}"))) {
                if error.kind() != std::io::ErrorKind::NotFound {
                    return serde_json::json!({ "ok": false });
                }
            }
        }
    }
    serde_json::json!({ "ok": true })
}

// ---- misc ----
#[tauri::command]
pub fn open_external(url: String) -> Result<(), String> {
    tauri_plugin_opener::open_url(&url, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn app_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}
