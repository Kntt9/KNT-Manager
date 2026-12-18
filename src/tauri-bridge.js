// Reimplements the exact `window.api` surface the old Electron preload.js
// exposed, on top of Tauri's invoke/listen, so renderer.js needed zero
// call-site changes when the app moved off Electron.
(() => {
  const T = window.__TAURI__;
  const invoke = T.core.invoke;
  const listen = T.event.listen;
  const win = T.window.getCurrentWindow();

  window.api = {
    minimize: () => win.minimize(),
    maximize: () => win.toggleMaximize(),
    close: () => win.close(),
    setTitle: (title) => win.setTitle(title),

    loadAccounts: () => invoke('accounts_load'),
    addAccount: (account) => invoke('accounts_add', { account }),
    removeAccount: (id) => invoke('accounts_remove', { id }),
    restoreAccount: (id) => invoke('accounts_restore', { id }),
    purgeAccount: (id) => invoke('accounts_purge', { id }),
    emptyTrash: () => invoke('accounts_empty_trash'),
    updateAccount: (id, data) => invoke('accounts_update', { id, data }),
    reorderAccounts: (ids) => invoke('accounts_reorder', { ids }),

    loadPackages: () => invoke('packages_load'),
    savePackages: (packages) => invoke('packages_save', { packages }),

    openLogin: (creds) => invoke('roblox_open_login', {
      username: creds ? creds.username : null,
      password: creds ? creds.password : null,
    }),
    openSignup: (username, password) => invoke('open_signup', { username, password }),
    openAccountInBrowser: (cookie) => invoke('roblox_open_account_browser', { cookie }),
    cancelLogin: () => invoke('login_cancel'),
    validateCookie: (cookie) => invoke('roblox_validate_cookie', { cookie }),

    setRobloxVolume: (percent) => invoke('roblox_set_volume', { percent }),
    killAllRoblox: () => invoke('roblox_kill_all'),
    killOneRoblox: (id) => invoke('roblox_kill_one', { id }),
    getRunningCount: () => invoke('roblox_running_count'),
    getWatchedIds: () => invoke('roblox_watched_ids'),
    getHomeIds: () => invoke('roblox_home_ids'),
    killHomeRoblox: () => invoke('roblox_kill_home'),
    arrangeRobloxWindows: () => invoke('roblox_arrange_windows'),
    layoutWindows: (on, options) => invoke('roblox_layout', { on, options: options || null }),
    syncInstances: () => invoke('roblox_sync_instances'),
    trimRobloxMemory: () => invoke('roblox_trim_memory'),
    trimAccountMemory: (id) => invoke('roblox_trim_account_memory', { id }),
    setAccountPriority: (id, priority) => invoke('roblox_set_account_priority', { id, priority }),
    onAllRobloxClosed: (cb) => listen('roblox:allClosed', () => cb()),
    onRobloxHome: (cb) => listen('roblox:home', (e) => cb(e.payload)),

    launchRoblox: (id, cookie, target) => invoke('roblox_launch', { id, cookie, target }),
    cancelLaunch: (id) => invoke('roblox_launch_cancel', { id }),
    openExternal: (url) => invoke('open_external', { url }),
    getAppVersion: () => invoke('app_version'),

    trackingCapturePreview: (id) => invoke('tracking_capture_preview', { id }),
    trackingCaptureAndSend: (id, username, webhookUrl, regions) => invoke('tracking_capture_and_send', { id, username, webhookUrl, regions }),
    trackingValidateWebhook: (url) => invoke('tracking_validate_webhook', { url }),

    loadSettings: () => invoke('settings_load'),
    saveSettings: (data) => invoke('settings_save', { data }),

    encStatus: () => invoke('enc_status'),
    encUnlock: (pass) => invoke('enc_unlock', { pass }),
    encSetKey: (pass) => invoke('enc_set_key', { pass }),
    clearAppData: () => invoke('clear_app_data'),

    backupCreate: (password) => invoke('backup_create', { password }),
    backupRestore: (password) => invoke('backup_restore', { password }),
    backupAutoCreate: (password, keep) => invoke('backup_auto_create', { password, keep }),
    backupList: () => invoke('backup_list'),
    backupDelete: (name) => invoke('backup_delete', { name }),
    backupRestorePath: (path, password) => invoke('backup_restore_path', { path, password }),
    backupAutoPassword: () => invoke('backup_auto_password'),

    multiInstanceStatus: () => invoke('multiinstance_status'),
    antiAfkStatus: () => invoke('antiafk_status'),
    hideAllWindows: (hide) => invoke('roblox_hide_all', { hide }),
    getBandwidth: () => invoke('bandwidth_status'),
    applyBandwidth: (on, kbps) => invoke('bandwidth_apply', { on, kbps }),

    readGenHistory: () => invoke('genhistory_read'),
    writeGenHistory: (list) => invoke('genhistory_write', { list }),
    clearGenHistory: () => invoke('genhistory_clear'),

    readFFlags: () => invoke('fflag_read'),
    writeFFlags: (flags) => invoke('fflag_write', { flags }),
    readFpsCap: () => invoke('fps_read'),
    writeFpsCap: (cap) => invoke('fps_write', { cap }),

    onWindowVisibility: (cb) => listen('window:visibility', (e) => cb(e.payload)),
    onChromeProgress: (cb) => listen('chrome:download-progress', (e) => cb(e.payload)),
    onRobloxClosed: (cb) => listen('roblox:closed', (e) => cb(e.payload)),
    onRobloxStarted: (cb) => listen('roblox:started', (e) => cb(e.payload)),
    onRobloxCount: (cb) => listen('roblox:count', (e) => cb(e.payload)),
    onLogEntry: (cb) => listen('log:entry', (e) => cb(e.payload)),

    getRobloxVersion: (channel) => invoke('roblox_get_version', { channel: channel || null }),
    getGameName: (placeId, cookie) => invoke('roblox_get_game_name', { placeIdOrTarget: placeId, cookie }),
    // *.roblox.com sends no CORS headers -- fetch() from the webview's real
    // https://tauri.localhost origin gets blocked (Electron's file:// origin was
    // exempt from this, which is why this needs a Rust-side detour).
    // Returns { ok, status, data } to mirror the fetch()+r.json() shape callers used.
    robloxGet: (url) => invoke('roblox_get_json', { url }),
    robloxGetAuth: (url, cookie) => invoke('roblox_get_json_auth', { url, cookie }),
    weaoExploits: () => invoke('weao_get_exploits'),
    // api.altgen.me sends no Access-Control-Allow-Origin either -- same CORS
    // gap as robloxGet above. Returns { status, data } (data is the API's own
    // { success, message/error, data } JSON body).
    followUser: (cookie, username) => invoke('roblox_follow_user', { cookie, username }),
    altgenGenerate: (apiKey, quantity) => invoke('altgen_generate', { apiKey, quantity }),

    // Auto-update (tauri-plugin-updater). checkForUpdates resolves with the
    // update object { version, date, body, downloadUrl } or null when the app
    // is up to date; installUpdate(update) downloads and installs it (the app
    // relaunches itself on success on Windows).
    checkForUpdates: () => invoke('plugin:updater|check'),
    installUpdate: (update) => invoke('plugin:updater|download_and_install', { update }),
  };

  // Electron version showed the BrowserWindow only once the page had painted
  // (win.once('ready-to-show', ...)). Tauri's window starts hidden the same
  // way (see tauri.conf.json "visible": false) -- reveal it once the renderer
  // finished its boot decision (lock screen up, or first content painted),
  // signalled via window.__kntBootDone, so the app never flashes its empty
  // shell. Hard reveal after 4s regardless (the Rust side force-shows at 5s
  // as the last backstop), so a broken frontend still surfaces itself.
  const reveal = () => invoke('show_main_window').catch(() => {});
  const armReveal = () => {
    const t0 = Date.now();
    const t = setInterval(() => {
      if (window.__kntBootDone || Date.now() - t0 > 4000) { clearInterval(t); reveal(); }
    }, 100);
  };
  if (document.readyState === 'complete' || document.readyState === 'interactive') armReveal();
  else document.addEventListener('DOMContentLoaded', armReveal);
})();
