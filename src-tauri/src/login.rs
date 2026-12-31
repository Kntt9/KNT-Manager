use crate::state::AppState;
use chromiumoxide::browser::{Browser, BrowserConfig};
use chromiumoxide::cdp::browser_protocol::network::SetCookieParams;
use futures::StreamExt;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use url::Url;

fn system_chrome_paths() -> Vec<PathBuf> {
    let home = std::env::var("USERPROFILE").unwrap_or_default();
    let pf = std::env::var("ProgramFiles").unwrap_or_else(|_| r"C:\Program Files".into());
    let pf86 =
        std::env::var("ProgramFiles(x86)").unwrap_or_else(|_| r"C:\Program Files (x86)".into());
    let local =
        std::env::var("LOCALAPPDATA").unwrap_or_else(|_| format!(r"{}\AppData\Local", home));
    vec![
        Path::new(&pf)
            .join("Google")
            .join("Chrome")
            .join("Application")
            .join("chrome.exe"),
        Path::new(&pf86)
            .join("Google")
            .join("Chrome")
            .join("Application")
            .join("chrome.exe"),
        Path::new(&local)
            .join("Google")
            .join("Chrome")
            .join("Application")
            .join("chrome.exe"),
        Path::new(&pf86)
            .join("Microsoft")
            .join("Edge")
            .join("Application")
            .join("msedge.exe"),
        Path::new(&pf)
            .join("Microsoft")
            .join("Edge")
            .join("Application")
            .join("msedge.exe"),
        Path::new(&pf)
            .join("BraveSoftware")
            .join("Brave-Browser")
            .join("Application")
            .join("brave.exe"),
        Path::new(&local)
            .join("BraveSoftware")
            .join("Brave-Browser")
            .join("Application")
            .join("brave.exe"),
    ]
}

fn chrome_cache_dir() -> PathBuf {
    crate::paths::app_data_dir().join("chrome-for-login")
}

fn find_cached_chrome() -> Option<PathBuf> {
    let dir = chrome_cache_dir();
    if !dir.exists() {
        return None;
    }
    fn walk(dir: &Path, depth: u32) -> Option<PathBuf> {
        if depth > 4 {
            return None;
        }
        let entries = std::fs::read_dir(dir).ok()?;
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file() && path.file_name().and_then(|n| n.to_str()) == Some("chrome.exe") {
                return Some(path);
            }
        }
        for entry in std::fs::read_dir(dir).ok()?.flatten() {
            let path = entry.path();
            if path.is_dir() {
                if let Some(found) = walk(&path, depth + 1) {
                    return Some(found);
                }
            }
        }
        None
    }
    walk(&dir, 0)
}

async fn download_chrome(app: &AppHandle, state: &AppState) -> Option<PathBuf> {
    let _ = app.emit(
        "chrome:download-progress",
        serde_json::json!({ "status": "downloading", "percent": 0 }),
    );

    let versions_json: Value = state
        .http
        .get("https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions.json")
        .send()
        .await
        .ok()?
        .json()
        .await
        .ok()?;
    let version = versions_json
        .get("channels")?
        .get("Stable")?
        .get("version")?
        .as_str()?
        .to_string();

    let platform = "win64"; // this app is Windows-only
    let url = format!(
        "https://storage.googleapis.com/chrome-for-testing-public/{}/{}/chrome-{}.zip",
        version, platform, platform
    );

    let cache_dir = chrome_cache_dir();
    let _ = std::fs::create_dir_all(&cache_dir);
    let zip_path = cache_dir.join("chrome.zip");

    let mut resp = state.http.get(&url).send().await.ok()?;
    let total = resp.content_length().unwrap_or(0);
    let mut downloaded: u64 = 0;
    let mut file = tokio::fs::File::create(&zip_path).await.ok()?;
    use tokio::io::AsyncWriteExt;
    while let Some(chunk) = resp.chunk().await.ok()? {
        file.write_all(&chunk).await.ok()?;
        downloaded += chunk.len() as u64;
        if total > 0 {
            let percent = ((downloaded as f64 / total as f64) * 100.0).round() as i64;
            let _ = app.emit(
                "chrome:download-progress",
                serde_json::json!({ "status": "downloading", "percent": percent }),
            );
        }
    }
    drop(file);

    let zip_path2 = zip_path.clone();
    let cache_dir2 = cache_dir.clone();
    let extracted = tokio::task::spawn_blocking(move || -> Option<PathBuf> {
        let file = std::fs::File::open(&zip_path2).ok()?;
        let mut archive = zip::ZipArchive::new(file).ok()?;
        archive.extract(&cache_dir2).ok()?;
        None::<PathBuf>
    })
    .await
    .ok()?;
    let _ = extracted;
    let _ = std::fs::remove_file(&zip_path);

    let _ = app.emit(
        "chrome:download-progress",
        serde_json::json!({ "status": "done" }),
    );
    find_cached_chrome()
}

async fn ensure_chrome(app: &AppHandle, state: &AppState) -> Option<PathBuf> {
    for p in system_chrome_paths() {
        if p.exists() {
            return Some(p);
        }
    }
    if let Some(p) = find_cached_chrome() {
        return Some(p);
    }
    download_chrome(app, state).await
}

pub struct LoginResult {
    pub success: bool,
    pub cookie: Option<String>,
    pub username: Option<String>,
    pub user_id: Option<String>,
    pub error: Option<String>,
}

// Credentials typed in the Add Account dialog so the official login page can
// arrive already filled. Memory only: they are never written to disk, never
// logged, and never stored on the account -- the account itself is still added
// from the .ROBLOSECURITY cookie Roblox issues after the login completes.
pub struct LoginCredentials {
    pub username: String,
    pub password: String,
}

fn is_login_page(url: &Url) -> bool {
    if url.origin().ascii_serialization() != "https://www.roblox.com" {
        return false;
    }
    let path = url.path().trim_end_matches('/');
    if path == "/login" {
        return true;
    }
    let Some(locale) = path.strip_prefix('/').and_then(|p| p.strip_suffix("/login")) else {
        return false;
    };
    let letters = |s: &str| s.len() == 2 && s.bytes().all(|c| c.is_ascii_alphabetic());
    letters(locale) || locale.split_once('-').is_some_and(|(a, b)| letters(a) && letters(b))
}

// Check again inside the document in case it navigated after the native URL check.
const PREFILL_HEAD: &str = r#"(function () {
  function onLoginPage() {
    return window === window.top && location.origin === 'https://www.roblox.com'
      && /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?login\/?$/i.test(location.pathname);
  }
  if (!onLoginPage() || window.__mrLoginPrefillInjected) return;
  window.__mrLoginPrefillInjected = true;

  var creds = {
    username: "#;
const PREFILL_MIDDLE: &str = r#",
    password: "#;
const PREFILL_TAIL: &str = r#"
  };

  function setNativeValue(el, value) {
    var proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    var desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function usable(el) {
    return !el.disabled && !el.readOnly && el.getClientRects().length > 0
      && getComputedStyle(el).visibility === 'visible';
  }

  var attempts = 0;
  var stable = 0;
  function stop() {
    clearInterval(timer);
    document.removeEventListener('input', onEdit, true);
    window.removeEventListener('pagehide', stop);
    creds.username = creds.password = '';
  }
  function onEdit(event) {
    if (event.isTrusted && event.target instanceof HTMLInputElement) stop();
  }

  function tryFill() {
    if (!onLoginPage() || ++attempts > 120) return stop();
    var fields = Array.from(document.querySelectorAll('input')).filter(usable);
    var passwords = fields.filter(el => el.type === 'password' && el.autocomplete !== 'new-password');
    var pass = passwords.find(el => el.matches('#login-password')) ||
      (passwords.length === 1 ? passwords[0] : null);
    if (!pass) { stable = 0; return; }
    var candidates = fields.filter(el => el.form === pass.form && ['text','email','tel'].includes(el.type));
    var user = candidates.find(el => el.matches('#login-username, [name="username" i], [autocomplete~="username"]'))
      || (candidates.length === 1 ? candidates[0] : null);
    if (!user) { stable = 0; return; }
    if (user.value && user.value !== creds.username) return stop();
    // A remounted field may contain a leading space. Trusted edits already stop
    // this timer. Only repair a value matching the supplied text after trimStart.
    const canFillPassword = () => {
      const current = pass.value.trimStart();
      return !current || current === creds.password;
    };
    if (!canFillPassword()) return stop();

    // React can replace both nodes during hydration. Re-check the live fields
    // for a short interval, without dispatching events for unchanged values.
    if (user.value && pass.value === creds.password) {
      if (++stable >= 6) stop();
      return;
    }
    stable = 0;
    if (!user.value) setNativeValue(user, creds.username);
    if (user.value === creds.username && pass.isConnected && onLoginPage()
        && pass.value !== creds.password && canFillPassword()) {
      setNativeValue(pass, creds.password);
    }
  }
  document.addEventListener('input', onEdit, true);
  window.addEventListener('pagehide', stop);
  var timer = setInterval(tryFill, 250);
  tryFill();
})();"#;

// Composed by concatenation, not by placeholder replacement, so a username or
// password that happens to contain another placeholder cannot corrupt the
// script (or splice code into it).
fn build_prefill_script(username: &str, password: &str) -> String {
    let user_literal = serde_json::to_string(username).unwrap_or_else(|_| "\"\"".into());
    let pass_literal = serde_json::to_string(password).unwrap_or_else(|_| "\"\"".into());
    let mut out = String::with_capacity(
        PREFILL_HEAD.len() + user_literal.len() + PREFILL_MIDDLE.len() + pass_literal.len() + PREFILL_TAIL.len(),
    );
    out.push_str(PREFILL_HEAD);
    out.push_str(&user_literal);
    out.push_str(PREFILL_MIDDLE);
    out.push_str(&pass_literal);
    out.push_str(PREFILL_TAIL);
    out
}

// Native Tauri window instead of driving a downloaded Chrome over CDP --
// Chrome 136+ forces the "controlled by automated test software" banner and
// full tabbed UI whenever CDP is attached (--app=<url> gets ignored), so a
// clean chromeless login window isn't possible that way anymore. A
// WebviewWindow has no tabs/address bar by default and reads cookies via
// cookies_for_url() with no CDP needed.
pub async fn open_login(
    app: &AppHandle,
    state: &AppState,
    credentials: Option<LoginCredentials>,
) -> LoginResult {
    let label = format!("login-{}", uuid::Uuid::new_v4().simple());
    let login_url = match Url::parse("https://www.roblox.com/login") {
        Ok(u) => u,
        Err(e) => {
            return LoginResult {
                success: false,
                cookie: None,
                username: None,
                user_id: None,
                error: Some(e.to_string()),
            }
        }
    };

    // Deliver once after navigation, never to an intermediate page or frame.
    let pending_login = std::sync::Mutex::new(credentials);
    // incognito: a persistent cookie store here would leak the session
    // across login attempts, silently reusing whichever account was already
    // logged in instead of showing a fresh login page.
    let window = match tauri::WebviewWindowBuilder::new(app, &label, tauri::WebviewUrl::External(login_url))
        .title("Log in to Roblox")
        .inner_size(900.0, 720.0)
        .resizable(true)
        .center()
        .incognito(true)
        .on_page_load(move |window, payload| {
            if !matches!(payload.event(), tauri::webview::PageLoadEvent::Finished)
                || !is_login_page(payload.url())
            {
                return;
            }
            if let Some(creds) = pending_login.lock().unwrap().take() {
                let _ = window.eval(build_prefill_script(&creds.username, &creds.password));
            }
        })
        .build()
    {
        Ok(w) => w,
        Err(e) => {
            return LoginResult {
                success: false,
                cookie: None,
                username: None,
                user_id: None,
                error: Some(format!("Failed to open login window: {}", e)),
            }
        }
    };

    let closed = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    {
        let closed2 = closed.clone();
        window.on_window_event(move |event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                closed2.store(true, std::sync::atomic::Ordering::SeqCst);
            }
        });
    }

    // Cancel any still-running previous attempt first -- state.login_cancel
    // is a single slot, so a stray "Use browser" -> Back -> "Use browser"
    // sequence could otherwise clobber a still-live sender.
    if let Some(stale) = state.login_cancel.lock().unwrap().take() {
        let _ = stale.send(());
    }
    let (cancel_tx, mut cancel_rx) = tokio::sync::oneshot::channel::<()>();
    *state.login_cancel.lock().unwrap() = Some(cancel_tx);

    let cookie_url = Url::parse("https://www.roblox.com").unwrap();
    let result = async {
        let started = std::time::Instant::now();
        let timeout = Duration::from_secs(5 * 60);
        loop {
            if started.elapsed() >= timeout {
                return LoginResult { success: false, cookie: None, username: None, user_id: None, error: Some("Timed out waiting for login. Please try again.".into()) };
            }
            if closed.load(std::sync::atomic::Ordering::SeqCst) {
                return LoginResult { success: false, cookie: None, username: None, user_id: None, error: Some("Login window closed".into()) };
            }
            tokio::select! {
                _ = &mut cancel_rx => {
                    return LoginResult { success: false, cookie: None, username: None, user_id: None, error: Some("Login window closed".into()) };
                }
                _ = tokio::time::sleep(Duration::from_millis(1200)) => {
                    let found = window
                        .cookies_for_url(cookie_url.clone())
                        .ok()
                        .and_then(|cookies| {
                            cookies.into_iter().find(|c| {
                                c.name() == ".ROBLOSECURITY" && c.value().len() > 100
                            })
                        })
                        .map(|c| c.value().to_string());
                    if let Some(cookie_val) = found {
                        let info = crate::roblox_api::fetch_user_info(state, &cookie_val).await;
                        if !info.ok {
                            return LoginResult { success: false, cookie: None, username: None, user_id: None, error: Some(info.reason.unwrap_or_else(|| "Could not verify account.".into())) };
                        }
                        return LoginResult { success: true, cookie: Some(cookie_val), username: info.username, user_id: info.user_id, error: None };
                    }
                }
            }
        }
    }
    .await;

    // Not clearing state.login_cancel here -- if a newer open_login call
    // already cancelled and replaced it, doing so would rip out its sender.
    let _ = window.destroy();
    result
}

pub fn cancel_login(state: &AppState) {
    if let Some(tx) = state.login_cancel.lock().unwrap().take() {
        let _ = tx.send(());
    }
}

// Cleans up mr-login-* temp profile dirs left behind by older builds.
pub fn sweep_stale_login_profiles() {
    let Ok(entries) = std::fs::read_dir(std::env::temp_dir()) else {
        return;
    };
    let cutoff = std::time::SystemTime::now() - Duration::from_secs(6 * 60 * 60);
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        if !name.starts_with("mr-login-") {
            continue;
        }
        if let Ok(meta) = entry.metadata() {
            if meta.modified().map(|t| t < cutoff).unwrap_or(false) {
                let _ = std::fs::remove_dir_all(entry.path());
            }
        }
    }
}

// "Open in browser": launches a real Chrome window with the account's
// cookie pre-seeded, and leaves it open for the user.
pub async fn open_account_in_browser(
    app: &AppHandle,
    state: &AppState,
    cookie: &str,
) -> Result<(), String> {
    let chrome_path = ensure_chrome(app, state)
        .await
        .ok_or_else(|| "Failed to find or download Chrome".to_string())?;

    let config = BrowserConfig::builder()
        .chrome_executable(&chrome_path)
        .with_head()
        .args(vec!["--disable-blink-features=AutomationControlled"])
        .build()
        .map_err(|e| format!("Failed to launch Chrome: {}", e))?;

    let (browser, mut handler) = Browser::launch(config)
        .await
        .map_err(|e| format!("Failed to launch Chrome: {}", e))?;
    tokio::spawn(async move { while handler.next().await.is_some() {} });

    let page = browser
        .new_page("about:blank")
        .await
        .map_err(|e| e.to_string())?;
    let cookie_params = SetCookieParams::builder()
        .name(".ROBLOSECURITY")
        .value(cookie)
        .domain(".roblox.com")
        .url("https://www.roblox.com")
        .http_only(true)
        .secure(true)
        .build()
        .map_err(|e| e.to_string())?;
    page.execute(cookie_params)
        .await
        .map_err(|e| e.to_string())?;
    page.goto("https://www.roblox.com/home")
        .await
        .map_err(|e| e.to_string())?;

    std::mem::forget(browser);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    // The script is a fixed template with two JSON string literals spliced in.
    // Decoding them back proves a password with quotes, backslashes or a line
    // break lands in the login form exactly as typed -- and cannot end the
    // literal early and run as code.
    fn literal_between(script: &str, from: &str, to: &str) -> String {
        let start = script.find(from).expect("literal start") + from.len();
        let end = script[start..].find(to).expect("literal end") + start;
        script[start..end].to_string()
    }

    #[test]
    fn prefill_only_targets_official_login_pages() {
        for route in ["/login", "/pt/login/", "/pt-BR/login?from=app"] {
            assert!(is_login_page(&Url::parse(&format!("https://www.roblox.com{route}")).unwrap()));
        }
        for other in [
            "http://www.roblox.com/login", "https://www.roblox.com:444/login",
            "https://example.org/login", "https://www.roblox.com/signup",
            "https://www.roblox.com/account/login", "https://www.roblox.com/login/reset",
        ] {
            assert!(!is_login_page(&Url::parse(other).unwrap()));
        }
    }

    #[test]
    fn prefill_script_carries_credentials_verbatim() {
        let username = "My.User+tag \"weird\" \\ name";
        let password = "p@ss \"quoted\" \\ back\nline2\r\n#<script>";
        let script = build_prefill_script(username, password);

        let user_literal = literal_between(&script, "    username: ", ",\n    password: ");
        let pass_literal = literal_between(&script, "    password: ", "\n  };");
        assert_eq!(serde_json::from_str::<String>(&user_literal).unwrap(), username);
        assert_eq!(serde_json::from_str::<String>(&pass_literal).unwrap(), password);
    }

    #[test]
    fn prefill_script_stays_a_single_valid_string_per_field() {
        // Every line break must be escaped: the decoded literal above already
        // proves it, and this pins the line count so a future template edit
        // that pastes raw user text fails here instead of in the app.
        let clean = build_prefill_script("user", "pass");
        let hostile = build_prefill_script("u\nline", "p\nline\r\nline");
        assert_eq!(clean.lines().count(), hostile.lines().count());
    }

    #[test]
    fn prefill_script_targets_the_login_form_and_fills_react_inputs() {
        let script = build_prefill_script("user", "pass");
        // Selectors seen on the live login page (roblox.com/login -> /pt/login).
        assert!(script.contains("#login-username"));
        assert!(script.contains("#login-password"));
        // A plain value assignment is ignored by React; the native setter is
        // what makes the form actually accept the text.
        assert!(script.contains("getOwnPropertyDescriptor(proto, 'value')"));
        assert!(script.contains("new Event('input', { bubbles: true })"));
    }
}
