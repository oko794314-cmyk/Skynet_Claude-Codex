//! Прикраси поза застосунком: маскот Іскрик і гірлянда.
//! Це той самий exe з ключем `--decor`: окремий процес без ядра, тож прикраси лишаються на екрані, коли головне
//! вікно закрите. Налаштування лежать у `%LOCALAPPDATA%\Skynet\decor.json`; пише головне вікно, читає цей процес.

use std::collections::HashMap;
use std::net::TcpListener;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// Порт-замок: поки процес прикрас живий, порт зайнятий, тож другий не запуститься.
const LOCK_PORT: u16 = 47616;
const PET: f64 = 150.0;

fn dir() -> Option<PathBuf> {
    Some(PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("Skynet"))
}

fn config() -> String {
    dir().and_then(|d| std::fs::read_to_string(d.join("decor.json")).ok()).unwrap_or_else(|| "{}".into())
}

fn wanted(json: &str) -> bool {
    json.contains("\"on\":true")
}

fn running() -> bool {
    TcpListener::bind(("127.0.0.1", LOCK_PORT)).is_err()
}

fn spawn() {
    if running() {
        return;
    }
    let Ok(exe) = std::env::current_exe() else { return };
    let _ = std::process::Command::new(exe)
        .arg("--decor")
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn();
}

/// Під час старту застосунку: якщо щось із прикрас увімкнене, піднімаємо їхній процес.
pub fn start_if_wanted() {
    if wanted(&config()) {
        spawn();
    }
}

/// Запуск разом із Windows: лише коли людина сама ввімкнула перемикач у налаштуваннях.
#[cfg(windows)]
fn autostart(on: bool) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
    let mut cmd = std::process::Command::new("reg");
    if on {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        cmd.args(["add", KEY, "/v", "SkynetDecor", "/t", "REG_SZ", "/f", "/d"])
            .arg(format!("\"{}\" --decor", exe.display()));
    } else {
        cmd.args(["delete", KEY, "/v", "SkynetDecor", "/f"]);
    }
    cmd.creation_flags(0x0800_0000).output().map(|_| ()).map_err(|e| e.to_string())
}
#[cfg(not(windows))]
fn autostart(_on: bool) -> Result<(), String> {
    Err("лише Windows".into())
}

/// Команди від головного вікна (`decor_set`, `decor_autostart`) і від самих прикрас.
pub fn command(
    app: &tauri::AppHandle,
    window: &WebviewWindow,
    action: &str,
    name: Option<String>,
    x: Option<i32>,
    y: Option<i32>,
    rects: Option<Vec<[i32; 4]>>,
) -> Result<(), String> {
    let label = window.label();
    let own = label == "pet" || label == "garland";
    match action {
        "decor_set" if own || label == "main" => {
            let json = name.ok_or("немає налаштувань")?;
            if json.len() > 4096 || !json.trim_start().starts_with('{') {
                return Err("некоректні налаштування".into());
            }
            let d = dir().ok_or("немає LOCALAPPDATA")?;
            std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
            std::fs::write(d.join("decor.json"), &json).map_err(|e| e.to_string())?;
            if label == "main" && wanted(&json) {
                spawn();
            }
            Ok(())
        }
        "decor_autostart" if label == "main" => autostart(x == Some(1)),
        "decor_ready" if own || label == "main" => {
            push(window, &config());
            Ok(())
        }
        "decor_show" if own => window.show().map_err(|e| e.to_string()),
        "decor_hide" if own => {
            window.hide().map_err(|e| e.to_string())?;
            // обидва вікна сховані й нічого не ввімкнено — процес більше не потрібен
            if !wanted(&config()) && app.webview_windows().values().all(|w| !w.is_visible().unwrap_or(false)) {
                app.exit(0);
            }
            Ok(())
        }
        "decor_hit" if own => {
            let list = rects.unwrap_or_default().into_iter().map(|a| (a[0], a[1], a[2], a[3])).collect();
            if let Ok(mut g) = app.state::<super::Hits>().0.lock() {
                g.insert(label.to_string(), list);
            }
            Ok(())
        }
        "pet_move" if label == "pet" => {
            let (Some(x), Some(y)) = (x, y) else { return Err("потрібні x, y".into()) };
            window.set_position(tauri::LogicalPosition::new(x as f64, y as f64)).map_err(|e| e.to_string())
        }
        _ => Err("невідома дія".into()),
    }
}

fn push(w: &WebviewWindow, json: &str) {
    // файл пишуть лише наші сторінки; перевірка «починається з {» + JSON.parse на сторінці не дають виконати сторонній код
    let quoted = format!("{json:?}");
    let _ = w.eval(&format!("window.__decor&&window.__decor(JSON.parse({quoted}))"));
}

fn build(app: &tauri::AppHandle, label: &str, page: &str, w: f64, h: f64) -> Option<WebviewWindow> {
    let win = WebviewWindowBuilder::new(app, label, WebviewUrl::App(page.into()))
        .title("Skynet decor")
        .inner_size(w, h)
        .visible(false)
        .transparent(true)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .shadow(false)
        .build()
        .ok()?;
    let _ = win.set_ignore_cursor_events(true);
    Some(win)
}

pub fn run() {
    let Ok(_lock) = TcpListener::bind(("127.0.0.1", LOCK_PORT)) else { return };
    let mut context = tauri::generate_context!();
    context.config_mut().app.windows.clear(); // головне вікно тут не потрібне
    let app = tauri::Builder::default()
        .manage(super::Hits(Mutex::new(HashMap::new())))
        .invoke_handler(tauri::generate_handler![super::desk_window])
        .manage(super::Pops::default())
        .manage(super::Backend { url: String::new(), token: String::new(), error: None, child: Mutex::new(None) })
        .setup(|app| {
            let handle = app.handle().clone();
            // гірлянду можна розвісити будь-де, тому її вікно на весь монітор (наскрізне для миші поза лампочками)
            let (wide, tall) = handle.primary_monitor().ok().flatten().map_or((1920.0, 1080.0), |m| (m.size().width as f64 / m.scale_factor(), m.size().height as f64 / m.scale_factor() - 1.0));
            if let Some(g) = build(&handle, "garland", "decor-garland.html", wide, tall) {
                if let Some(m) = handle.primary_monitor().ok().flatten() {
                    let _ = g.set_position(*m.position());
                }
            }
            build(&handle, "pet", "decor-pet.html", PET, PET);
            super::watch_island(handle.clone());
            std::thread::spawn(move || {
                let mut seen = config();
                loop {
                    std::thread::sleep(std::time::Duration::from_millis(500));
                    let now = config();
                    if now != seen {
                        for w in handle.webview_windows().values() {
                            push(w, &now);
                        }
                        seen = now;
                    }
                }
            });
            Ok(())
        })
        .build(context);
    match app {
        Ok(app) => app.run(|_, _| {}),
        Err(e) => eprintln!("decor: {e}"),
    }
}
