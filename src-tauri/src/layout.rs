// What the running clients' windows look like and where they sit: lining them
// up small in rows (Auto layout). The request goes to the helper, which only
// makes ordinary window calls (SetWindowPos and friends); nothing is read from
// or injected into a client.
//
// The size trick that gets a window under Roblox's own minimum (816 x 638), and
// the idea of a small tiled grid, are from RoALT (MIT, Copyright (c) 2026
// inspectsoftware); see the notes in RobloxNative.cs.
use crate::helper::{self, DEFAULT_TIMEOUT};
use crate::native;
use crate::state::AppState;
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::AppHandle;

/// How Auto layout lays the windows out; what the dialog sends. Anything missing
/// or out of range falls back to the smallest, touching, top-left layout.
#[derive(Debug, Default, Deserialize, Clone, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct LayoutOptions {
    /// Client area of each window, in pixels.
    pub w: u32,
    pub h: u32,
    /// Where the first window goes: 0 top left, 1 top right, 2 bottom left, 3 bottom right.
    pub corner: u32,
    /// Pixels between windows; 0 = touching.
    pub gap: u32,
    /// Account ids to include; empty = every running one.
    pub ids: Vec<String>,
    /// Leave windows that are already lined up where they are, and only give the
    /// new ones the free cells (for a client that opens while the layout is on).
    pub append: bool,
    /// A saved workspace explicitly orders the selected windows.
    pub ordered: bool,
    /// Recalculate every window's size/slot (fit mode) but keep the undo baseline
    /// and never pull fullscreen/maximized windows back in.
    pub reflow: bool,
}

impl LayoutOptions {
    /// The same options with every value held to what the helper accepts (pure).
    pub fn clamped(&self) -> LayoutOptions {
        let (w, h) = if self.w == 0 || self.h == 0 {
            (DEFAULT_W, DEFAULT_H)
        } else {
            (self.w.clamp(160, 1280), self.h.clamp(90, 720))
        };
        LayoutOptions {
            w,
            h,
            corner: self.corner.min(3),
            gap: self.gap.min(64),
            ids: self.ids.clone(),
            append: self.append,
            ordered: self.ordered,
            reflow: self.reflow,
        }
    }
}

/// The smallest size offered: 16:9, so previews match.
pub const DEFAULT_W: u32 = 320;
pub const DEFAULT_H: u32 = 180;

/// (account id, pid) of every client this app launched and still sees, in a
/// stable order so the same accounts always land in the same cells.
fn running(state: &AppState) -> Vec<(String, u32)> {
    let mut v: Vec<(String, u32)> = state
        .account_pids
        .lock()
        .unwrap()
        .iter()
        .map(|(id, pid)| (id.clone(), *pid))
        .collect();
    v.sort();
    v
}

/// The helper request that tiles these processes (pure).
pub fn tile_command(pids: &[u32], o: &LayoutOptions) -> String {
    let o = o.clamped();
    let list: Vec<String> = pids.iter().map(u32::to_string).collect();
    format!(
        "tile|{}|{}|{}|{}|{}|{}|{}",
        list.join(","),
        o.w,
        o.h,
        o.corner,
        o.gap,
        u8::from(o.append),
        u8::from(o.reflow)
    )
}

/// The processes to lay out: those of the chosen accounts, or every running one (pure).
pub fn pids_for(running: &[(String, u32)], ids: &[String]) -> Vec<u32> {
    running
        .iter()
        .filter(|(id, _)| ids.is_empty() || ids.contains(id))
        .map(|(_, pid)| *pid)
        .collect()
}

fn layout_pids(mut tracked: Vec<(String, u32)>, options: &LayoutOptions) -> Vec<u32> {
    if options.ordered {
        tracked.sort_by_key(|(id, _)| options.ids.iter().position(|key| key == id));
    }
    pids_for(&tracked, &options.ids)
}

/// Lines the running windows up as `options` say (`on`), or puts them back as
/// they were. PIDs that no longer exist (or belong to the hidden home/tray
/// launcher, which has no game window) are skipped before the helper sees them.
pub async fn layout(app: &AppHandle, state: &AppState, on: bool, options: LayoutOptions) -> Value {
    if !cfg!(windows) {
        return json!({ "ok": false, "error": "Windows only" });
    }
    let cmd = if on {
        let alive = native::native_pids(app, state).await;
        let home = native::home_pids(app, state).await.unwrap_or_default();
        let mut tracked = running(state);
        if let Some(alive) = &alive {
            tracked.retain(|(_, pid)| alive.contains(pid) && !home.contains(pid));
        }
        let pids = layout_pids(tracked, &options);
        if pids.is_empty() {
            return json!({ "ok": false, "error": "No running accounts to lay out" });
        }
        tile_command(&pids, &options)
    } else {
        "untile".to_string()
    };
    match helper::call(app, state, &cmd, DEFAULT_TIMEOUT).await {
        Ok(n) => json!({ "ok": true, "count": n.trim().parse::<u32>().unwrap_or(0) }),
        Err(e) => json!({ "ok": false, "error": e }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tiles_every_pid_at_the_small_size_by_default() {
        let d = LayoutOptions::default();
        assert_eq!(tile_command(&[10, 20, 30], &d), "tile|10,20,30|320|180|0|0|0|0");
        assert_eq!(tile_command(&[], &d), "tile||320|180|0|0|0|0");
    }

    #[test]
    fn options_are_held_to_what_the_helper_takes() {
        let wild = LayoutOptions { w: 99999, h: 5, corner: 9, gap: 500, ..Default::default() };
        assert_eq!(tile_command(&[1], &wild), "tile|1|1280|90|3|64|0|0");
        let set = LayoutOptions { w: 480, h: 270, corner: 3, gap: 8, append: true, ..Default::default() };
        assert_eq!(tile_command(&[7, 8], &set), "tile|7,8|480|270|3|8|1|0");
        let reflow = LayoutOptions { w: 480, h: 270, corner: 1, gap: 4, reflow: true, ..Default::default() };
        assert_eq!(tile_command(&[7, 8], &reflow), "tile|7,8|480|270|1|4|0|1");
        // only one of the two sizes given: the default size, not a sliver
        let half = LayoutOptions { w: 640, h: 0, ..Default::default() };
        assert_eq!(tile_command(&[1], &half), "tile|1|320|180|0|0|0|0");
    }

    #[test]
    fn only_the_chosen_accounts_are_laid_out() {
        let running = vec![("a".to_string(), 1), ("b".to_string(), 2), ("c".to_string(), 3)];
        assert_eq!(pids_for(&running, &[]), vec![1, 2, 3]);
        assert_eq!(pids_for(&running, &["c".to_string(), "a".to_string()]), vec![1, 3]);
        assert_eq!(pids_for(&running, &["gone".to_string()]), Vec::<u32>::new());
    }

    #[test]
    fn workspace_order_skips_missing_and_repeated_ids() {
        let opts = LayoutOptions { ordered: true, ids: vec!["c".into(), "gone".into(), "a".into(), "c".into()], ..Default::default() };
        assert_eq!(layout_pids(vec![("a".into(), 1), ("b".into(), 2), ("c".into(), 3)], &opts), vec![3,1]);
    }

    #[test]
    fn options_arrive_from_the_page_in_camel_case() {
        let o: LayoutOptions =
            serde_json::from_str(r#"{"w":480,"h":270,"corner":2,"gap":4,"ids":["x"],"append":true}"#)
                .unwrap();
        assert_eq!(o, LayoutOptions { w: 480, h: 270, corner: 2, gap: 4, ids: vec!["x".into()], append: true, reflow: false, ordered: false });
        let empty: LayoutOptions = serde_json::from_str("{}").unwrap();
        assert_eq!(empty, LayoutOptions::default());
    }
}
