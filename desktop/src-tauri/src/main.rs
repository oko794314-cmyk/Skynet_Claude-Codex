// Skynet desktop: вікно з інтерфейсом і запуск ядра Skynet_Claude-Codex (python -m skynet_core.server) як дочірнього процесу.
// Backend слухає лише 127.0.0.1 на випадковому порту й приймає запити тільки з launch-token,
// який знає це вікно. Якщо оболонка закривається (навіть аварійно), backend завершується сам:
// він стежить за своїм stdin, який тримає відкритим цей процес.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod pet;

use std::collections::HashMap;
use std::fs::File;
use std::net::TcpListener;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{Manager, RunEvent};

mod quick;
mod snow;
mod tray;

struct Backend {
    url: String,
    token: String,
    error: Option<String>,
    child: Mutex<Option<Child>>,
}

#[derive(Serialize)]
struct BackendInfo {
    url: String,
    token: String,
    error: Option<String>,
}

#[tauri::command]
fn backend_info(state: tauri::State<'_, Backend>) -> BackendInfo {
    BackendInfo { url: state.url.clone(), token: state.token.clone(), error: state.error.clone() }
}

/// Додатки, які можна винести з головного вікна на робочий стіл окремими вікнами.
const POP_APPS: [&str; 2] = ["chat", "notes"];

/// Положення, розмір і вибір «показувати в панелі завдань» для винесеного вікна (фізичні пікселі).
#[derive(Clone, Copy)]
struct PopGeo {
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    taskbar: bool,
}

/// Запам'ятані вікна: читаються з `%LOCALAPPDATA%\Skynet\popout.txt` при першому зверненні й пишуться назад
/// при закритті вікна та виході (рядок `додаток x y w h панель_завдань`). `x == i32::MIN` — положення ще не відоме.
#[derive(Default)]
struct Pops {
    geo: Mutex<Option<HashMap<String, PopGeo>>>,
    /// Поведінка під час перетягування: коли створено вікно, чи воно вже виходило за межі головного, лічильник рухів.
    rt: Mutex<HashMap<String, PopRt>>,
}

struct PopRt {
    created: std::time::Instant,
    was_out: bool,
    stamp: u64,
}

/// Центр вікна всередині головного вікна Skynet?
fn center_in_main(app: &tauri::AppHandle, w: &tauri::Window) -> bool {
    let Some(main) = app.get_webview_window("main") else { return false };
    if main.is_minimized().unwrap_or(true) {
        return false;
    }
    let (Ok(mp), Ok(ms), Ok(p), Ok(s)) = (main.outer_position(), main.outer_size(), w.outer_position(), w.outer_size()) else {
        return false;
    };
    let (cx, cy) = (p.x + s.width as i32 / 2, p.y + s.height as i32 / 2);
    cx > mp.x && cx < mp.x + ms.width as i32 && cy > mp.y && cy < mp.y + ms.height as i32
}

/// Користувач перетягнув винесене вікно назад на головне й відпустив (рухи припинились на 700 мс) — просимо
/// сторінку повернути вкладку в Skynet. Початкові рухи після створення (до 1,5 с) не рахуємо.
fn watch_drag_back(window: &tauri::Window) {
    let label = window.label().to_string();
    let app = window.app_handle().clone();
    let inside = center_in_main(&app, window);
    let pops = app.state::<Pops>();
    let my = {
        let mut rt = pops.rt.lock().unwrap_or_else(|e| e.into_inner());
        let Some(r) = rt.get_mut(&label) else { return };
        if r.created.elapsed() < std::time::Duration::from_millis(1500) {
            return;
        }
        if !inside {
            r.was_out = true;
        }
        r.stamp += 1;
        r.stamp
    };
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(700));
        let pops = app.state::<Pops>();
        let Some(wv) = app.get_webview_window(&label) else { return };
        let w = wv.as_ref().window();
        let go = {
            let mut rt = pops.rt.lock().unwrap_or_else(|e| e.into_inner());
            match rt.get_mut(&label) {
                Some(r) if r.stamp == my && r.was_out && center_in_main(&app, &w) => {
                    r.was_out = false;
                    true
                }
                _ => false,
            }
        };
        if go {
            let _ = wv.eval("window.dispatchEvent(new Event('sk-dockback'))");
        }
    });
}

fn pops_file() -> Option<PathBuf> {
    Some(PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("Skynet").join("popout.txt"))
}

impl Pops {
    fn with<R>(&self, f: impl FnOnce(&mut HashMap<String, PopGeo>) -> R) -> R {
        let mut guard = self.geo.lock().unwrap_or_else(|e| e.into_inner());
        let map = guard.get_or_insert_with(|| {
            let mut m = HashMap::new();
            let text = pops_file().and_then(|p| std::fs::read_to_string(p).ok()).unwrap_or_default();
            for line in text.lines() {
                let f: Vec<&str> = line.split_whitespace().collect();
                if let [app, x, y, w, h, t] = f[..] {
                    if let (true, Ok(x), Ok(y), Ok(w), Ok(h)) =
                        (POP_APPS.contains(&app), x.parse(), y.parse(), w.parse::<u32>(), h.parse::<u32>())
                    {
                        m.insert(app.to_string(), PopGeo { x, y, w: w.max(200), h: h.max(200), taskbar: t == "1" });
                    }
                }
            }
            m
        });
        f(map)
    }

    fn save(&self) {
        let text = self.with(|m| {
            m.iter()
                .filter(|(_, g)| g.x != i32::MIN)
                .map(|(a, g)| format!("{a} {} {} {} {} {}\n", g.x, g.y, g.w, g.h, u8::from(g.taskbar)))
                .collect::<String>()
        });
        if let Some(path) = pops_file() {
            if let Some(dir) = path.parent() {
                let _ = std::fs::create_dir_all(dir);
            }
            let _ = std::fs::write(path, text);
        }
    }

    /// Запам'ятати поточне положення вікна `pop-<додаток>` (згорнуте вікно має хибні координати — пропускаємо).
    fn remember(&self, window: &tauri::Window) {
        let Some(app) = window.label().strip_prefix("pop-") else { return };
        if window.is_minimized().unwrap_or(false) {
            return;
        }
        if let (Ok(p), Ok(s)) = (window.outer_position(), window.inner_size()) {
            self.with(|m| {
                let taskbar = m.get(app).map_or(true, |g| g.taskbar);
                m.insert(app.to_string(), PopGeo { x: p.x, y: p.y, w: s.width, h: s.height, taskbar });
            });
        }
    }
}

/// Єдина команда для сторінки інтерфейсу: відкрити/сфокусувати вікно додатка на робочому столі (`open`)
/// або закрити те вікно, з якого її викликали (`close`). Адресу backend і токен сторінка не передає й не бачить:
/// вікно відкривається з токеном у #-фрагменті адреси, а не в рядку запиту.
#[tauri::command]
async fn desk_window(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    state: tauri::State<'_, Backend>,
    pops: tauri::State<'_, Pops>,
    action: String,
    name: Option<String>,
    taskbar: Option<bool>,
    x: Option<i32>,
    y: Option<i32>,
    w: Option<u32>,
    h: Option<u32>,
    rects: Option<Vec<[i32; 4]>>,
    ms: Option<u32>,
    hwnd: Option<i64>,
)-> Result<(), String> {
    // острівець на столі та фокус на головне вікно — окремо від керування винесеними вікнами
    if let Some(done) = pet::action(&window, &action, name.as_deref(), taskbar, x, y, w, h, ms, hwnd) {
        return done;
    }
    match action.as_str() {
        "island_hit" | "toast_hit" | "pet_hit" | "snow_hit" => {
            // сторінка повідомляє, де зараз видимі острівець / картки (фізичні пікселі відносно вікна); решта вікна — наскрізна
            let label = action.trim_end_matches("_hit");
            if window.label() != label {
                return Err(format!("лише для вікна {label}"));
            }
            let list: Vec<(i32, i32, i32, i32)> = match rects {
                Some(r) => r.into_iter().map(|a| (a[0], a[1], a[2], a[3])).collect(),
                None => match (x, y, w, h) {
                    (Some(x), Some(y), Some(w), Some(h)) => vec![(x, y, w as i32, h as i32)],
                    _ => vec![],
                },
            };
            if let Ok(mut g) = app.state::<Hits>().0.lock() {
                g.insert(label.to_string(), list);
            }
            return Ok(());
        }
        "island_top" | "toast_top" => {
            if window.label() == "island" || window.label() == "toast" {
                let _ = window.set_always_on_top(true);
            }
            return Ok(());
        }
        "toast_show" => {
            if let Some(t) = app.get_webview_window("toast") {
                place_toast(&app, &t);
                let _ = t.show();
            }
            return Ok(());
        }
        "toast_hide" => {
            if let Some(t) = app.get_webview_window("toast") {
                let _ = t.hide();
            }
            return Ok(());
        }
        "island_show" => {
            if let Some(i) = app.get_webview_window("island") {
                let _ = i.show();
                pet::unfold(&i, true);
            } else if !state.url.is_empty() {
                open_island(app.clone(), &state.url, &state.token);
            }
            return Ok(());
        }
        "island_hide" => {
            if let Some(i) = app.get_webview_window("island") {
                let _ = i.hide();
            }
            return Ok(());
        }
        "pet_show" => {
            if !state.url.is_empty() {
                pet::open(app.clone(), &state.url, &state.token);
                watch_island(app.clone());
            }
            return Ok(());
        }
        "pet_hide" => {
            // вимкнений маскот не лишає по собі нічого: ні вікна, ні потоку, ні відеопам'яті
            if let Some(p) = app.get_webview_window(pet::LABEL) {
                let _ = p.destroy();
            }
            return Ok(());
        }
        "snow_show" => {
            if !state.url.is_empty() {
                snow::open(app.clone(), &state.url);
                watch_island(app.clone());
            }
            return Ok(());
        }
        "snow_hide" => {
            snow::close(&app);
            return Ok(());
        }
        "snow_shy" => {
            snow::shy(&app, taskbar.unwrap_or(false));
            return Ok(());
        }
        "zone_show" => {
            // вікно «Зони агента»: на весь основний монітор, приймає мишу для виділення
            if let Some(z) = app.get_webview_window("zone") {
                place_fullscreen(&app, &z);
                if let Ok(mut g) = app.state::<Hits>().0.lock() {
                    g.remove("zone"); // поки виділяють — вікно приймає мишу скрізь
                }
                let _ = z.set_ignore_cursor_events(false);
                let _ = z.show();
                let _ = z.set_always_on_top(true);
                let _ = z.set_focus();
            } else if !state.url.is_empty() {
                open_zone(app.clone(), &state.url, &state.token, true);
            }
            return Ok(());
        }
        "zone_hide" => {
            if let Some(z) = app.get_webview_window("zone") {
                if let Ok(mut g) = app.state::<Hits>().0.lock() {
                    g.remove("zone");
                }
                let _ = z.hide();
            }
            return Ok(());
        }
        "shot_open" => {
            // знімок екрана: сторінка сама бере заморожений кадр і лише тоді просить показати вікно (shot_show)
            if let Some(s) = app.get_webview_window("shot") {
                let _ = s.eval("window.__open&&window.__open()");
            } else if !state.url.is_empty() {
                open_shot(app.clone(), &state.url, &state.token);
            }
            return Ok(());
        }
        "shot_show" | "shot_hide" => {
            if window.label() != "shot" {
                return Err("лише для вікна shot".into());
            }
            if action == "shot_show" {
                place_fullscreen(&app, &window);
                let _ = window.show();
                let _ = window.set_always_on_top(true);
                let _ = window.set_focus();
            } else {
                let _ = window.hide();
            }
            return Ok(());
        }
        "zone_hit" => {
            // режим «дивлюсь наживо»: вікно наскрізне для миші скрізь, крім скляної панелі (прямокутники від сторінки)
            if window.label() != "zone" {
                return Err("лише для вікна zone".into());
            }
            let list: Vec<(i32, i32, i32, i32)> = rects.unwrap_or_default().into_iter().map(|a| (a[0], a[1], a[2], a[3])).collect();
            if let Ok(mut g) = app.state::<Hits>().0.lock() {
                g.insert("zone".to_string(), list);
            }
            watch_island(app.clone());
            return Ok(());
        }
        "quick_show" => {
            // віконце біля курсора (текст, файли, копії, рядок): name = режим
            let mode = name.unwrap_or_default();
            if ["text", "files", "clips", "ask", "ring"].contains(&mode.as_str()) {
                quick::show(&app, &mode, false);
            }
            return Ok(());
        }
        "quick_hide" => {
            quick::hide(&app);
            return Ok(());
        }
        "quick_mouse" => {
            // які кнопки миші мають дії (рядок від ядра)
            quick::mouse(&app, &name.unwrap_or_default());
            return Ok(());
        }
        "focus_main" => {
            tray::show_main(&app);
            return Ok(());
        }
        "main_toggle" => {
            tray::toggle_main(&app);
            return Ok(());
        }
        "main_stay" => {
            // x: 1 = хрестик лише ховає вікно (острівець і клавіші живуть далі), 0 = закриває Skynet
            tray::STAY.store(x.unwrap_or(1) != 0, Ordering::SeqCst);
            return Ok(());
        }
        "quit" => {
            app.exit(0);
            return Ok(());
        }
        _ => {}
    }
    match action.as_str() {
        "close" | "minimize" | "toggle_max" | "drag" | "rect" => {
            // керування вікном без системної рамки: сторінка сама малює заголовок, а оболонка виконує рух, зміну розміру тощо
            if !window.label().starts_with("pop-") && window.label() != "main" {
                return Err("лише для головного й винесених вікон".into());
            }
            match action.as_str() {
                "close" => window.close().map_err(|e| e.to_string()),
                "minimize" => window.minimize().map_err(|e| e.to_string()),
                "toggle_max" => {
                    if window.is_maximized().unwrap_or(false) { window.unmaximize() } else { window.maximize() }.map_err(|e| e.to_string())
                }
                "drag" => window.start_dragging().map_err(|e| e.to_string()),
                _ => {
                    // зміна розміру за краї: сторінка рахує нову рамку під час перетягування, оболонка її застосовує
                    let (Some(x), Some(y), Some(w), Some(h)) = (x, y, w, h) else { return Err("потрібні x, y, w, h".into()) };
                    window.set_size(tauri::PhysicalSize::new(w.max(360), h.max(320))).map_err(|e| e.to_string())?;
                    window.set_position(tauri::PhysicalPosition::new(x, y)).map_err(|e| e.to_string())
                }
            }
        }
        "open" => {
            let name = name.filter(|n| POP_APPS.contains(&n.as_str())).ok_or("невідомий додаток")?;
            let label = format!("pop-{name}");
            if let Some(tb) = taskbar {
                pops.with(|m| {
                    m.entry(name.clone())
                        .or_insert(PopGeo { x: i32::MIN, y: 0, w: 520, h: 680, taskbar: tb })
                        .taskbar = tb;
                });
            }
            if let Some(w) = app.get_webview_window(&label) {
                if let Some(tb) = taskbar {
                    let _ = w.set_skip_taskbar(!tb);
                }
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
                return Ok(());
            }
            if state.url.is_empty() {
                return Err("backend не запущено".into());
            }
            // токен — у #-фрагменті: він не потрапляє ні в рядок запиту, ні в журнали; сторінка забирає його в sessionStorage
            let target = format!("{0}/ui/index.html?win={name}#skapi={0}&sktoken={1}", state.url, state.token)
                .parse()
                .map_err(|_| "некоректна адреса")?;
            let saved = pops.with(|m| m.get(&name).copied());
            let title = if name == "chat" { "Скайнет — Чат" } else { "Скайнет — Нотатки" };
            let w = tauri::WebviewWindowBuilder::new(&app, &label, tauri::WebviewUrl::External(target))
                .disable_drag_drop_handler()
                .title(title)
                .decorations(false)
                .transparent(true)
                .shadow(false)
                .resizable(true)
                .min_inner_size(360.0, 320.0)
                .skip_taskbar(saved.map_or(false, |g| !g.taskbar))
                .visible(false)
                .build()
                .map_err(|e| e.to_string())?;
            // збережене положення має потрапляти на наявний монітор (екран могли відключити)
            let place = saved.filter(|g| g.x != i32::MIN).filter(|g| {
                app.available_monitors().unwrap_or_default().iter().any(|m| {
                    let (p, s) = (m.position(), m.size());
                    g.x + 80 > p.x && g.x < p.x + s.width as i32 - 80 && g.y >= p.y && g.y < p.y + s.height as i32 - 80
                })
            });
            let dropped = x.zip(y);
            let (sw, sh) = saved.filter(|g| g.x != i32::MIN).map_or((520, 680), |g| (g.w, g.h));
            match (dropped, place) {
                (Some((dx, dy)), _) => {
                    // вкладку відпустили поза Skynet — вікно з'являється там, де відпустили (заголовок під курсором)
                    let _ = w.set_size(tauri::PhysicalSize::new(sw, sh));
                    let _ = w.set_position(tauri::PhysicalPosition::new(dx - sw as i32 / 2, (dy - 20).max(0)));
                }
                (None, Some(g)) => {
                    let _ = w.set_size(tauri::PhysicalSize::new(g.w, g.h));
                    let _ = w.set_position(tauri::PhysicalPosition::new(g.x, g.y));
                }
                (None, None) => {
                    let _ = w.set_size(tauri::LogicalSize::new(520.0, 680.0));
                    let _ = w.center();
                }
            }
            pops.rt.lock().unwrap_or_else(|e| e.into_inner()).insert(
                label.clone(),
                PopRt { created: std::time::Instant::now(), was_out: dropped.is_some(), stamp: 0 },
            );
            let _ = w.show();
            let _ = w.set_focus();
            Ok(())
        }
        _ => Err("невідома дія".into()),
    }
}

fn free_port()-> std::io::Result<u16> {
    Ok(TcpListener::bind("127.0.0.1:0")?.local_addr()?.port())
}

fn new_token() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("системний генератор випадкових чисел недоступний");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Значення з файлу налаштувань `%LOCALAPPDATA%\Skynet\<name>` (один рядок): так запуск подвійним кліком
/// знає, де Python і backend, без змінних середовища.
fn from_config(name: &str) -> Option<PathBuf> {
    let base = std::env::var_os("LOCALAPPDATA")?;
    let text = std::fs::read_to_string(PathBuf::from(base).join("Skynet").join(name)).ok()?;
    let line = text.trim();
    if line.is_empty() { None } else { Some(PathBuf::from(line)) }
}

/// Тека `name` поруч з програмою: так влаштована встановлена версія (scripts/build_release.py), де ядро
/// і Python лежать усередині й не потрібні ні setup.bat, ні файли налаштувань від build-app.bat.
fn bundled(name: &str) -> Option<PathBuf> {
    let dir = std::env::current_exe().ok()?.parent()?.join(name);
    dir.is_dir().then_some(dir)
}

/// Каталог ядра (корінь репозиторію Skynet_Claude-Codex): SKYNET_CORE_DIR, далі `core-dir.txt`, далі два рівні вгору
/// від `desktop/src-tauri` (розробка). Імена свої, щоб не зачепити налаштування старого Skynet5 у тій самій теці.
fn backend_dir() -> PathBuf {
    std::env::var_os("SKYNET_CORE_DIR")
        .map(PathBuf::from)
        .or_else(|| bundled("core"))
        .or_else(|| from_config("core-dir.txt"))
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.."))
}

/// Python ядра: SKYNET_CORE_PYTHON, далі `core-python.txt`, далі `.venv` у корені репозиторію (його створює setup.bat).
fn python(dir: &PathBuf) -> PathBuf {
    let mut options: Vec<PathBuf> = Vec::new();
    if let Some(p) = std::env::var_os("SKYNET_CORE_PYTHON") {
        options.push(PathBuf::from(p));
    }
    if let Some(p) = bundled("python") {
        options.push(p.join("python.exe"));
    }
    if let Some(p) = from_config("core-python.txt") {
        options.push(p);
    }
    options.push(dir.join(".venv").join("Scripts").join("python.exe"));
    options.iter().find(|p| p.exists()).cloned().unwrap_or_else(|| options.into_iter().last().unwrap_or_default())
}

fn spawn_backend(port: u16, token: &str) -> Result<Child, String> {
    let dir = backend_dir();
    let py = python(&dir);
    if !py.exists() {
        return Err(format!("Не знайдено Python ядра: {} (запусти setup.bat у корені репозиторію)", py.display()));
    }
    // журнал попереднього запуску не губиться: саме в ньому видно, чому ядро впало
    let log_path = std::env::temp_dir().join("skynet-core.log");
    let _ = std::fs::rename(&log_path, log_path.with_extension("prev.log"));
    let log = File::create(log_path).map_err(|e| e.to_string())?;
    let mut cmd = Command::new(&py);
    cmd.args(["-m", "skynet_core.server"])
        .env("SKYNET_API_PORT", port.to_string())
        .env("SKYNET_API_TOKEN", token)
        .env("SKYNET_EXIT_ON_STDIN_EOF", "1")
        .env("PYTHONUTF8", "1")
        .env("PYTHONIOENCODING", "utf-8")
        .env("PYTHONNOUSERSITE", "1") // чужі пакети з профілю користувача не мають ламати ядро
        .current_dir(&dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::from(log));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.spawn().map_err(|e| format!("Не вдалося запустити ядро: {e}"))
}

/// Чекає, поки backend віддасть інтерфейс (до ~40 с). Простий HTTP-запит без зайвих залежностей.
fn ui_ready(url: &str) -> bool {
    use std::io::{Read, Write};
    let addr = url.trim_start_matches("http://");
    for _ in 0..80 {
        if let Ok(mut s) = std::net::TcpStream::connect(addr) {
            let _ = s.set_read_timeout(Some(std::time::Duration::from_secs(2)));
            let req = format!("GET /ui/index.html HTTP/1.0\r\nHost: {addr}\r\nConnection: close\r\n\r\n");
            let mut head = [0u8; 16];
            if s.write_all(req.as_bytes()).is_ok() && s.read(&mut head).is_ok() && head.starts_with(b"HTTP/1.1 200") {
                return true;
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(500));
    }
    false
}

/// Чи слухає ядро свій порт.
fn listening(url: &str) -> bool {
    url.trim_start_matches("http://")
        .parse()
        .is_ok_and(|a| std::net::TcpStream::connect_timeout(&a, std::time::Duration::from_secs(2)).is_ok())
}

/// Стежить за ядром, поки живе програма. Впало чи перестало відповідати: вікно показує власний екран «Ви офлайн»
/// (а не помилку браузера про 127.0.0.1), ядро піднімається знову на тому ж порту з тим самим токеном,
/// і вікна повертаються самі.
fn keep_core(app: tauri::AppHandle, window: tauri::WebviewWindow, offline: Option<tauri::Url>, url: String, token: String) {
    let port: u16 = url.rsplit(':').next().and_then(|p| p.parse().ok()).unwrap_or_default();
    let (mut deaf, mut tries) = (0u32, 0u32);
    let mut down = false;
    loop {
        std::thread::sleep(std::time::Duration::from_secs(2));
        {
            let state = app.state::<Backend>();
            let Ok(mut slot) = state.child.lock() else { return };
            let Some(child) = slot.as_mut() else { return }; // програма закривається
            let exited = !matches!(child.try_wait(), Ok(None));
            deaf = if exited || listening(&url) { 0 } else { deaf + 1 };
            if !exited && deaf < 5 {
                if !down || deaf > 0 {
                    continue;
                }
            } else {
                if !down {
                    down = true;
                    if let Some(page) = offline.clone() {
                        let _ = window.navigate(page);
                    }
                }
                let _ = child.kill(); // лише власне ядро
                let _ = child.wait();
                deaf = 0;
                tries += 1;
                if tries > 3 && tries % 5 != 0 {
                    continue; // падає раз за разом: пробуємо рідше
                }
                if let Ok(new) = spawn_backend(port, &token) {
                    *child = new;
                }
            }
        }
        if down && ui_ready(&url) {
            down = false;
            tries = 0;
            let _ = window.eval(format!("location.replace('{url}/ui/v2/index.html#skapi={url}&sktoken={token}')"));
            for (label, helper) in app.webview_windows() {
                if label != "main" && !label.starts_with("pop-") {
                    let _ = helper.eval("location.reload()");
                }
            }
        }
    }
}

/// Прозоре вікно поверх усього екрана, крізь яке проходять кліки: власний курсор агента й підсвітка країв екрана,
/// поки він керує комп'ютером. Якщо створити не вдалось — решта застосунку працює як раніше.
fn open_overlay(handle: tauri::AppHandle, url: &str, token: &str) {
    let target = format!("{url}/ui/overlay.html#skapi={url}&sktoken={token}");
    let h = handle.clone();
    let _ = handle.run_on_main_thread(move || {
        let Ok(parsed) = target.parse() else { return };
        let Some(monitor) = h.primary_monitor().ok().flatten() else { return };
        let built = tauri::WebviewWindowBuilder::new(&h, "overlay", tauri::WebviewUrl::External(parsed))
            .title("Skynet overlay")
            .minimizable(false)
            .transparent(true)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .focused(false)
            .shadow(false)
            .build();
        if let Ok(w) = built {
            let _ = w.set_position(*monitor.position());
            // one pixel short of the screen: a window over all of it makes Windows push an auto-hidden taskbar underneath
            let _ = w.set_size(tauri::PhysicalSize::new(monitor.size().width, monitor.size().height.saturating_sub(1)));
            let _ = w.set_ignore_cursor_events(true);
            exclude_from_capture(&w);
        }
    });
}

/// Динамічний острівець на робочому столі: прозоре вікно ФІКСОВАНОГО розміру поверх усіх програм угорі по центру екрана.
/// Анімації розгортання робить сама сторінка (CSS), тож вікно не змінює розмір і нічого не смикається. Прозора частина вікна
/// наскрізна для миші: окремий потік вмикає/вимикає прийом подій залежно від того, чи курсор над самим острівцем.
const ISLAND_W: f64 = 860.0; // найширша вкладка у великому розмірі
const ISLAND_H: f64 = 680.0; // найвища вкладка й місце під краплі

struct Hits(Mutex<HashMap<String, Vec<(i32, i32, i32, i32)>>>);

fn place_island(app: &tauri::AppHandle, w: &tauri::WebviewWindow) {
    let Some(mon) = app.primary_monitor().ok().flatten() else { return };
    let k = mon.scale_factor();
    let (pw, ph) = ((ISLAND_W * k).round() as u32, (ISLAND_H * k).round() as u32);
    let x = mon.position().x + (mon.size().width as i32 - pw as i32) / 2;
    let _ = w.set_size(tauri::PhysicalSize::new(pw, ph));
    let _ = w.set_position(tauri::PhysicalPosition::new(x, mon.position().y));
}

static ISLAND_WATCH: AtomicBool = AtomicBool::new(false);

/// Службові вікна поверх екрана (острівець угорі, сповіщення в правому нижньому куті) наскрізні для миші скрізь, крім видимих прямокутників.
/// Один потік ~30 мс стежить за курсором: курсор над острівцем (без запасу) або карткою — вікно приймає події, поза ними — ні.
fn watch_island(handle: tauri::AppHandle) {
    if ISLAND_WATCH.swap(true, Ordering::SeqCst) {
        return; // потік один на весь час роботи застосунку
    }
    std::thread::spawn(move || {
        let mut ignoring: HashMap<&'static str, Option<bool>> = HashMap::new();
        let mut tick = 0u32;
        let mut last = None;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(30));
            tick = tick.wrapping_add(1);
            if tick % 8 == 0 {
                // «згорнути все» (Win+M, Win+D, агент чи інша програма) — про вікна програм. Острівець, пет і сніг кнопки
                // «розгорнути» не мають, тож повертаються самі; сховати їх можна лише в Налаштуваннях.
                for label in ["island", pet::LABEL, snow::LABEL] {
                    if let Some(w) = handle.get_webview_window(label).filter(|w| w.is_visible().unwrap_or(false)) {
                        pet::unfold(&w, label == "island" && tick % 40 == 0);
                    }
                }
            }
            // курсор стоїть: кожне запитання про вікно займає головний потік, тож без руху миші питаємо вчетверо рідше
            let at = pet::os::cursor();
            if at.is_some() && at == last && !pet::grabbed() && tick % 4 != 0 {
                continue;
            }
            last = at;
            for (label, pad_css) in [("island", 0.0_f64), ("toast", 3.0_f64), ("zone", 2.0_f64), (pet::LABEL, 0.0_f64), (snow::LABEL, 0.0_f64)] {
                let Some(w) = handle.get_webview_window(label) else { ignoring.insert(label, None); continue };
                if !w.is_visible().unwrap_or(false) {
                    ignoring.insert(label, None);
                    continue;
                }
                let hits = handle.state::<Hits>().0.lock().ok().and_then(|g| g.get(label).cloned());
                if label == "zone" && hits.is_none() {
                    ignoring.insert(label, None); // зона в режимі виділення: мишею керує zone_show
                    continue;
                }
                let rects = hits.unwrap_or_default();
                let inside = match (w.cursor_position(), w.outer_position()) {
                    (Ok(c), Ok(o)) => {
                        let pad = (pad_css * w.scale_factor().unwrap_or(1.0)) as i32;
                        let (cx, cy) = (c.x as i32 - o.x, c.y as i32 - o.y);
                        rects.iter().any(|&(x, y, rw, rh)| cx >= x - pad && cx <= x + rw + pad && cy >= y - pad && cy <= y + rh + pad)
                    }
                    _ => false,
                };
                let inside = inside || (label == pet::LABEL && pet::grabbed()); // поки маскота тягнуть, миша лишається його
                // кнопку вже тримають: сніг не перехоплює чуже перетягування й не відпускає своє, поки кулю не покладуть
                let inside = match label {
                    snow::LABEL if snow::hands_off() => false,
                    snow::LABEL if pet::os::pressed() => ignoring.get(label).copied().flatten() == Some(false),
                    _ => inside,
                };
                let want = !inside; // true = пропускати події миші крізь вікно
                if ignoring.get(label).copied().flatten() != Some(want) && w.set_ignore_cursor_events(want).is_ok() {
                    ignoring.insert(label, Some(want));
                    // поза острівцем вікно наскрізне й сторінка не бачить миші: повідомляємо їй, що курсор зайшов/вийшов
                    if label == "island" {
                        let _ = w.eval(if want { "window.__skOut&&window.__skOut()" } else { "window.__skIn&&window.__skIn()" });
                    }
                }
            }
        }
    });
}

/// Службові вікна поверх екрана (оверлей курсора, зона) не потрапляють у знімки екрана, які робить агент:
/// так рамка зони й курсор агента не заважають моделі бачити, що під ними. Windows 10 2004+; інакше просто без цього.
#[cfg(windows)]
fn exclude_from_capture(w: &tauri::WebviewWindow) {
    #[link(name = "user32")]
    extern "system" {
        fn SetWindowDisplayAffinity(hwnd: isize, affinity: u32) -> i32;
    }
    const WDA_EXCLUDEFROMCAPTURE: u32 = 0x11;
    if let Ok(h) = w.hwnd() {
        unsafe {
            SetWindowDisplayAffinity(h.0 as isize, WDA_EXCLUDEFROMCAPTURE);
        }
    }
}
#[cfg(not(windows))]
fn exclude_from_capture(_w: &tauri::WebviewWindow) {}

fn place_fullscreen(app: &tauri::AppHandle, w: &tauri::WebviewWindow) {
    if let Some(mon) = app.primary_monitor().ok().flatten() {
        let _ = w.set_position(*mon.position());
        let _ = w.set_size(*mon.size());
    }
}

/// «Зона агента»: прозоре вікно на весь основний монітор. Створюється прихованим і чекає гарячої клавіші
/// (сигнал zone-open від backend) або кнопки в застосунку.
fn open_zone(handle: tauri::AppHandle, url: &str, token: &str, show: bool) {
    let target = format!("{url}/ui/zone.html#skapi={url}&sktoken={token}");
    let h = handle.clone();
    let _ = handle.run_on_main_thread(move || {
        if h.get_webview_window("zone").is_some() {
            return;
        }
        let Ok(parsed) = target.parse() else { return };
        let built = tauri::WebviewWindowBuilder::new(&h, "zone", tauri::WebviewUrl::External(parsed))
            .title("Skynet zone")
            .minimizable(false)
            .visible(show)
            .transparent(true)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .focused(show)
            .shadow(false)
            .build();
        if let Ok(w) = built {
            place_fullscreen(&h, &w);
            exclude_from_capture(&w);
        }
    });
}

/// Знімок екрана: заморожений кадр на весь основний монітор, на якому виділяють і малюють. З'являється з першим знімком.
fn open_shot(handle: tauri::AppHandle, url: &str, token: &str) {
    let target = format!("{url}/ui/shot.html#skapi={url}&sktoken={token}");
    let h = handle.clone();
    let _ = handle.run_on_main_thread(move || {
        if h.get_webview_window("shot").is_some() {
            return;
        }
        let Ok(parsed) = target.parse() else { return };
        let built = tauri::WebviewWindowBuilder::new(&h, "shot", tauri::WebviewUrl::External(parsed))
            .title("Skynet shot")
            .minimizable(false)
            .visible(false)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .shadow(false)
            .build();
        if let Ok(w) = built {
            place_fullscreen(&h, &w);
        }
    });
}

const TOAST_W: f64 = 420.0;
const TOAST_H: f64 = 520.0;

/// Вікно сповіщень: правий нижній кут робочої області основного монітора (над панеллю завдань).
fn place_toast(app: &tauri::AppHandle, w: &tauri::WebviewWindow) {
    let Some(mon) = app.primary_monitor().ok().flatten() else { return };
    let k = mon.scale_factor();
    let (pw, ph) = ((TOAST_W * k).round() as i32, (TOAST_H * k).round() as i32);
    let wa = mon.work_area();
    let (ax, ay, aw, ah) = (wa.position.x, wa.position.y, wa.size.width as i32, wa.size.height as i32);
    let _ = w.set_size(tauri::PhysicalSize::new(pw as u32, ph as u32));
    let _ = w.set_position(tauri::PhysicalPosition::new(ax + aw - pw, ay + ah - ph));
}

fn open_toast(handle: tauri::AppHandle, url: &str, token: &str) {
    let target = format!("{url}/ui/toast.html#skapi={url}&sktoken={token}");
    let h = handle.clone();
    let _ = handle.run_on_main_thread(move || {
        if h.get_webview_window("toast").is_some() {
            return;
        }
        let Ok(parsed) = target.parse() else { return };
        let built = tauri::WebviewWindowBuilder::new(&h, "toast", tauri::WebviewUrl::External(parsed))
            .title("Skynet toast")
            .minimizable(false)
            .inner_size(TOAST_W, TOAST_H)
            .visible(false)
            .transparent(true)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .focused(false)
            .shadow(false)
            .build();
        if let Ok(w) = built {
            place_toast(&h, &w);
            let _ = w.set_ignore_cursor_events(true);
            watch_island(h.clone());
        }
    });
}

fn open_island(handle: tauri::AppHandle, url: &str, token: &str) {
    let target = format!("{url}/ui/island.html#skapi={url}&sktoken={token}");
    let h = handle.clone();
    let _ = handle.run_on_main_thread(move || {
        if h.get_webview_window("island").is_some() {
            return;
        }
        let Ok(parsed) = target.parse() else { return };
        let built = tauri::WebviewWindowBuilder::new(&h, "island", tauri::WebviewUrl::External(parsed))
            .disable_drag_drop_handler()
            .title("Skynet island")
            .minimizable(false)
            .inner_size(ISLAND_W, ISLAND_H)
            .transparent(true)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .focused(false)
            .shadow(false)
            .build();
        if let Ok(w) = built {
            place_island(&h, &w);
            let _ = w.set_ignore_cursor_events(true);
            watch_island(h.clone());
        }
    });
}

fn main() {
    if !tray::first() {
        return; // Skynet уже працює (можливо, без вікна): він сам себе покаже
    }
    // дані острівця, таймери й нагадування рахує головне вікно: сховане, воно не має засинати
    #[cfg(windows)]
    if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_none() {
        std::env::set_var(
            "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
            "--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows",
        );
    }
    let token = new_token();
    let (url, child, error) = match free_port() {
        Ok(port) => match spawn_backend(port, &token) {
            Ok(child) => (format!("http://127.0.0.1:{port}"), Some(child), None),
            Err(e) => (String::new(), None, Some(e)),
        },
        Err(e) => (String::new(), None, Some(format!("Немає вільного порту: {e}"))),
    };

    // Інтерфейс віддає сам backend (/ui/): так оновлення з GitHub діють без перезбирання застосунку.
    // Вбудована копія лишається запасною: якщо backend або /ui недоступні, вікно працює як раніше.
    let served = (!url.is_empty()).then(|| (url.clone(), token.clone()));

    let app = tauri::Builder::default()
        .manage(Backend { url, token, error, child: Mutex::new(child) })
        .manage(Pops::default())
        .manage(Hits(Mutex::new(HashMap::new())))
        .on_window_event(|window, event| {
            // оверлей і винесені вікна — окремі: коли закривається головне, закриваємо весь застосунок
            if ["island", pet::LABEL, snow::LABEL].contains(&window.label()) {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close(); // Alt+F4 чи агент: їх вимикають лише в Налаштуваннях
                }
            } else if window.label() == "main" {
                match event {
                    tauri::WindowEvent::CloseRequested { api, .. } if tray::stays(window.app_handle()) => {
                        api.prevent_close();
                        let _ = window.hide();
                        tray::told(window.app_handle());
                    }
                    tauri::WindowEvent::Destroyed => window.app_handle().exit(0),
                    _ => {}
                }
            } else if window.label() == "toast" || window.label() == "zone" || window.label() == "shot" || window.label() == "overlay" || window.label() == "quick" {
                // службові вікна: їх закриття (Alt+F4) не має впливати на застосунок
            } else if window.label().starts_with("pop-") {
                let pops = window.state::<Pops>();
                match event {
                    tauri::WindowEvent::Moved(_) => {
                        pops.remember(window);
                        watch_drag_back(window);
                    }
                    tauri::WindowEvent::Resized(_) => pops.remember(window),
                    tauri::WindowEvent::CloseRequested { .. } => {
                        pops.remember(window);
                        pops.save();
                    }
                    _ => {}
                }
            }
        })
        .setup(move |app| {
            tray::start(app.handle());
            if let Some((url, token)) = served {
                let window = app.get_webview_window("main");
                let handle = app.handle().clone();
                // адреса сторінки, вшитої в програму: поруч із нею лежить екран «Ви офлайн»
                let offline = window.as_ref().and_then(|w| w.url().ok()).and_then(|u| u.join("/v2/offline.html").ok());
                std::thread::spawn(move || {
                    if let Some(window) = window {
                        let watched = (handle.clone(), window.clone(), url.clone(), token.clone());
                        if ui_ready(&url) {
                            // replace, а не navigate: інакше «назад» (бокова кнопка миші) повертає на заставку без ядра
                            let _ = window.eval(format!("location.replace('{url}/ui/v2/index.html#skapi={url}&sktoken={token}')"));
                            open_overlay(handle.clone(), &url, &token);
                            open_island(handle.clone(), &url, &token);
                            open_zone(handle.clone(), &url, &token, false);
                            quick::open(handle.clone(), &url, &token);
                            open_toast(handle, &url, &token);
                        }
                        let (app, window, url, token) = watched;
                        keep_core(app, window, offline, url, token);
                    }
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![backend_info, desk_window])
        .build(tauri::generate_context!())
        .expect("Не вдалося запустити Скайнет");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            handle.state::<Pops>().save();
            if let Some(mut child) = handle.state::<Backend>().child.lock().ok().and_then(|mut c| c.take()) {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    });
}
