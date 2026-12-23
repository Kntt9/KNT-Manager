//! Read-only counters for tracked windows. The UI computes deltas while visible.
use crate::state::AppState;
use serde_json::{json, Value};

#[cfg(windows)]
fn cpu_ticks(pid: u32) -> Option<u64> {
    use windows::Win32::Foundation::{CloseHandle, FILETIME};
    use windows::Win32::System::Threading::{
        GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    let ticks = |f: FILETIME| ((f.dwHighDateTime as u64) << 32) | f.dwLowDateTime as u64;
    // SAFETY: the handle is owned here and closed on both success and failure.
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let [mut created, mut exited, mut kernel, mut user] = [FILETIME::default(); 4];
        let result = GetProcessTimes(handle, &mut created, &mut exited, &mut kernel, &mut user);
        let _ = CloseHandle(handle);
        result.ok()?;
        Some(ticks(kernel) + ticks(user))
    }
}

#[cfg(not(windows))]
fn cpu_ticks(_: u32) -> Option<u64> {
    None
}

#[tauri::command]
pub async fn instance_metrics(state: tauri::State<'_, AppState>) -> Result<Value, ()> {
    let tracked = state.account_pids.lock().map_err(|_| ())?.clone();
    let cores = std::thread::available_parallelism()
        .map(|v| v.get())
        .unwrap_or(1);
    let rows: Vec<_> = tracked.into_iter().map(|(id,pid)| {
        json!({"id":id,"pid":pid,"ticks":cpu_ticks(pid),"mb":crate::governor::working_set_mb(pid)})
    }).collect();
    Ok(json!({"rows": rows, "cores":cores}))
}
