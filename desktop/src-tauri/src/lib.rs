use std::{
    fs,
    net::{SocketAddr, TcpListener, TcpStream},
    path::PathBuf,
    sync::Mutex,
    time::Duration,
};

use tauri::{
    AppHandle, Listener, Manager, RunEvent, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_shell::{
    process::{CommandChild, CommandEvent},
    ShellExt,
};

/// Browser-like zoom steps (Chrome's zoom level ladder).
const ZOOM_LEVELS: &[f64] = &[
    0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0, 4.0, 5.0,
];

const ZOOM_INIT_SCRIPT: &str = include_str!("../init/zoom.js");
const EXTERNAL_LINKS_INIT_SCRIPT: &str = include_str!("../init/external-links.js");
const DESKTOP_UPDATE_INIT_SCRIPT: &str = include_str!("../init/update.js");
const DESKTOP_UPDATE_VERSION_PLACEHOLDER: &str = "\"__NO1_MEMOS_DESKTOP_VERSION__\"";

struct ServerProcess(Mutex<Option<CommandChild>>);
struct ZoomState(Mutex<f64>);

fn zoom_file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|dir| dir.join("zoom-factor"))
}

fn load_zoom(app: &AppHandle) -> f64 {
    zoom_file(app)
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|raw| raw.trim().parse::<f64>().ok())
        .filter(|zoom| (ZOOM_LEVELS[0]..=*ZOOM_LEVELS.last().unwrap()).contains(zoom))
        .unwrap_or(1.0)
}

fn save_zoom(app: &AppHandle, factor: f64) {
    if let Some(path) = zoom_file(app) {
        if let Some(dir) = path.parent() {
            let _ = fs::create_dir_all(dir);
        }
        let _ = fs::write(path, format!("{factor}"));
    }
}

fn desktop_update_init_script(version: &str) -> String {
    let version_json = serde_json::to_string(version).unwrap_or_else(|_| "\"0.0.0\"".to_string());
    DESKTOP_UPDATE_INIT_SCRIPT.replace(DESKTOP_UPDATE_VERSION_PLACEHOLDER, &version_json)
}

fn apply_zoom(window: &WebviewWindow, state: &ZoomState, factor: f64) {
    let factor = factor.clamp(ZOOM_LEVELS[0], *ZOOM_LEVELS.last().unwrap());
    *state.0.lock().unwrap() = factor;
    let _ = window.set_zoom(factor);
    save_zoom(window.app_handle(), factor);
}

/// Handles a zoom action emitted from the webview ("in", "out" or "reset").
///
/// The webview page is a remote origin (the local memos server), and Tauri's
/// ACL cannot grant app-defined commands to remote origins — but `core:default`
/// does allow event emission, so the injected script emits events instead of
/// invoking commands.
fn handle_zoom_action(app: &AppHandle, action: &str) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let state = app.state::<ZoomState>();
    let current = *state.0.lock().unwrap();
    let next = match action {
        "in" => ZOOM_LEVELS
            .iter()
            .copied()
            .find(|level| *level > current + 1e-9)
            .unwrap_or(*ZOOM_LEVELS.last().unwrap()),
        "out" => ZOOM_LEVELS
            .iter()
            .copied()
            .rev()
            .find(|level| *level < current - 1e-9)
            .unwrap_or(ZOOM_LEVELS[0]),
        "reset" => 1.0,
        _ => return,
    };
    apply_zoom(&window, &state, next);
}

/// Opens a vetted external URL with the system default handler.
fn open_external(app: &AppHandle, url: &str) {
    let allowed = Url::parse(url)
        .map(|parsed| matches!(parsed.scheme(), "http" | "https" | "mailto"))
        .unwrap_or(false);
    if allowed {
        let _ = app.opener().open_url(url, None::<&str>);
    }
}

/// Prefer a fixed port so origin-keyed browser storage (localStorage etc.)
/// stays stable across restarts; fall back to a random free port if taken.
fn pick_free_port() -> u16 {
    const PREFERRED_PORT: u16 = 23735;
    if TcpListener::bind(("127.0.0.1", PREFERRED_PORT)).is_ok() {
        return PREFERRED_PORT;
    }
    TcpListener::bind(("127.0.0.1", 0))
        .and_then(|listener| listener.local_addr())
        .map(|addr| addr.port())
        .unwrap_or(28484)
}

fn wait_for_server(port: u16) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    // Wait up to ~60s: first launch runs database migrations.
    for _ in 0..600 {
        if TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    false
}

fn spawn_server(app: &AppHandle, port: u16) -> tauri::Result<()> {
    let data_dir = app.path().app_data_dir()?;
    fs::create_dir_all(&data_dir)?;

    let (mut rx, child) = app
        .shell()
        .sidecar("memos")
        .map_err(|e| tauri::Error::Anyhow(e.into()))?
        .args([
            "--desktop",
            "--addr",
            "127.0.0.1",
            "--port",
            &port.to_string(),
            "--data",
            &data_dir.to_string_lossy(),
        ])
        .spawn()
        .map_err(|e| tauri::Error::Anyhow(e.into()))?;

    *app.state::<ServerProcess>().0.lock().unwrap() = Some(child);

    // Drain sidecar output so the channel never backs up; forward it for debugging.
    tauri::async_runtime::spawn(async move {
        while let Some(event) = rx.recv().await {
            match event {
                CommandEvent::Stdout(line) | CommandEvent::Stderr(line) => {
                    print!("[memos] {}", String::from_utf8_lossy(&line));
                }
                CommandEvent::Error(err) => eprintln!("[memos] process error: {err}"),
                CommandEvent::Terminated(status) => {
                    eprintln!("[memos] server exited: {status:?}");
                }
                _ => {}
            }
        }
    });

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    #[cfg(any(target_os = "macos", windows, target_os = "linux"))]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }));
    }

    builder
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_opener::init())
        .manage(ServerProcess(Mutex::new(None)))
        .manage(ZoomState(Mutex::new(1.0)))
        .setup(|app| {
            let handle = app.handle().clone();

            let initial_zoom = load_zoom(&handle);
            *handle.state::<ZoomState>().0.lock().unwrap() = initial_zoom;
            let update_init_script =
                desktop_update_init_script(&handle.package_info().version.to_string());

            let zoom_handle = handle.clone();
            app.listen_any("desktop-zoom", move |event| {
                // Payload arrives JSON-encoded (e.g. "\"in\"").
                if let Ok(action) = serde_json::from_str::<String>(event.payload()) {
                    handle_zoom_action(&zoom_handle, &action);
                }
            });

            let open_handle = handle.clone();
            app.listen_any("desktop-open-external", move |event| {
                if let Ok(url) = serde_json::from_str::<String>(event.payload()) {
                    open_external(&open_handle, &url);
                }
            });

            // Window starts on the bundled loading page, then navigates to the
            // local memos server once it accepts connections.
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("No.1 Memos")
                .inner_size(1280.0, 800.0)
                .min_inner_size(800.0, 600.0)
                .center()
                .initialization_script(ZOOM_INIT_SCRIPT)
                .initialization_script(EXTERNAL_LINKS_INIT_SCRIPT)
                .initialization_script(update_init_script.as_str())
                .build()?;

            let port = pick_free_port();
            spawn_server(&handle, port)?;

            std::thread::spawn(move || {
                let ready = wait_for_server(port);
                let handle_for_main = handle.clone();
                let _ = handle.run_on_main_thread(move || {
                    let Some(window) = handle_for_main.get_webview_window("main") else {
                        return;
                    };
                    if !ready {
                        let _ = window.eval("document.documentElement.dataset.state = 'error';");
                        return;
                    }
                    if let Ok(url) = Url::parse(&format!("http://127.0.0.1:{port}/")) {
                        let _ = window.navigate(url);
                        let _ = window.set_zoom(initial_zoom);
                    }
                });
            });

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                if let Some(child) = app.state::<ServerProcess>().0.lock().unwrap().take() {
                    let _ = child.kill();
                }
            }
        });
}
