// Маскот поверх робочого столу: маленьке прозоре вікно «pet», яке ходить екраном і сидить на вікнах програм.
// Куди йти, вирішує сторінка pet.html; тут — плавний рух, прив'язка до чужого вікна та відомості про екран:
// лише рамки видимих вікон і курсор (без назв і вмісту). Потік живе, поки існує вікно маскота.
use std::fmt::Write;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::Manager;

pub const LABEL: &str = "pet";
const START_W: f64 = 234.0;
const START_H: f64 = 267.0;

struct Tween {
    from: (f64, f64),
    to: (f64, f64),
    start: Instant,
    ms: f64,
    fall: bool,
}

/// Стан руху. Координати — лівий верхній кут вікна маскота, фізичні пікселі.
struct Motion {
    pos: (f64, f64),
    tween: Option<Tween>,
    attach: Option<(isize, i32, i32)>,
    grab: Option<(i32, i32)>,
}

static MOTION: Mutex<Motion> = Mutex::new(Motion { pos: (0.0, 0.0), tween: None, attach: None, grab: None });
/// Кожне нове вікно маскота має свій номер: потік старого вікна бачить чужий номер і завершується.
static GENERATION: AtomicU64 = AtomicU64::new(0);

fn motion<R>(f: impl FnOnce(&mut Motion) -> R) -> R {
    f(&mut MOTION.lock().unwrap_or_else(|e| e.into_inner()))
}

pub fn grabbed() -> bool {
    motion(|m| m.grab.is_some())
}

pub fn open(handle: tauri::AppHandle, url: &str, token: &str) {
    let target = format!("{url}/ui/pet.html#skapi={url}&sktoken={token}");
    let h = handle.clone();
    let _ = handle.run_on_main_thread(move || {
        if h.get_webview_window(LABEL).is_some() {
            return;
        }
        let Ok(parsed) = target.parse() else { return };
        let built = tauri::WebviewWindowBuilder::new(&h, LABEL, tauri::WebviewUrl::External(parsed))
            .disable_drag_drop_handler()
            .title("Skynet pet")
            .inner_size(START_W, START_H)
            .position(-4000.0, -4000.0) // поза екраном, доки сторінка не намалює маскота й не скаже, де він
            .transparent(true)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .focusable(false) // клік по маскоту не забирає фокус у програми, де людина працює
            .focused(false)
            .shadow(false)
            .build();
        if let Ok(w) = built {
            let _ = w.set_ignore_cursor_events(true);
            motion(|m| *m = Motion { pos: (-4000.0, -4000.0), tween: None, attach: None, grab: None });
            let me = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
            std::thread::spawn(move || live(w, me));
        }
    });
}

/// Дії вікна маскота. Повертає None, якщо дія не його.
#[allow(clippy::too_many_arguments)]
pub fn action(window: &tauri::WebviewWindow, action: &str, name: Option<&str>, on: Option<bool>, x: Option<i32>, y: Option<i32>, w: Option<u32>, h: Option<u32>, ms: Option<u32>, hwnd: Option<i64>) -> Option<Result<(), String>> {
    if !matches!(action, "pet_move" | "pet_attach" | "pet_grab" | "pet_drop" | "pet_away" | "pet_back" | "pet_size" | "pet_shy") {
        return None;
    }
    if window.label() != LABEL {
        return Some(Err("лише для вікна pet".into()));
    }
    let (x, y) = (x.unwrap_or(0), y.unwrap_or(0));
    match action {
        "pet_move" => motion(|m| {
            m.attach = None;
            let to = (x as f64, y as f64);
            let ms = ms.unwrap_or(0).min(60_000) as f64;
            if ms < 1.0 {
                m.pos = to;
                m.tween = None;
            } else {
                m.tween = Some(Tween { from: m.pos, to, start: Instant::now(), ms, fall: name == Some("fall") });
            }
        }),
        "pet_attach" => motion(|m| m.attach = hwnd.filter(|h| *h != 0).map(|h| (h as isize, x, y))),
        "pet_grab" => {
            let cursor = window.cursor_position().map(|c| (c.x as i32, c.y as i32)).unwrap_or((0, 0));
            motion(|m| {
                m.tween = None;
                m.attach = None;
                m.grab = Some((m.pos.0 as i32 - cursor.0, m.pos.1 as i32 - cursor.1));
            });
        }
        "pet_drop" => motion(|m| m.grab = None),
        "pet_away" => {
            let _ = window.hide();
        }
        "pet_back" => {
            let _ = window.show();
        }
        "pet_size" => {
            if let (Some(w), Some(h)) = (w, h) {
                let _ = window.set_size(tauri::PhysicalSize::new(w.clamp(80, 1600), h.clamp(80, 1600)));
            }
        }
        // поки агент працює з екраном, маскот не потрапляє в його знімки; решту часу його видно і в записі екрана
        _ => os::hide_from_capture(window, on.unwrap_or(false)),
    }
    Some(Ok(()))
}

/// Рухає вікно ~60 разів на секунду, лише коли є куди рухати, і кілька разів на секунду розповідає сторінці про екран.
fn live(window: tauri::WebviewWindow, me: u64) {
    let app = window.app_handle().clone();
    let (mut placed, mut told, mut last, mut raised) = ((i32::MIN, 0), Instant::now() - Duration::from_secs(9), String::new(), Instant::now());
    loop {
        if GENERATION.load(Ordering::SeqCst) != me || app.get_webview_window(LABEL).is_none() {
            return;
        }
        let (moving, held) = motion(|m| (m.tween.is_some() || m.grab.is_some() || m.attach.is_some(), m.grab.is_some()));
        if moving {
            let cursor = if held { os::cursor() } else { None };
            let place = motion(|m| {
                if let (Some((dx, dy)), Some(c)) = (m.grab, cursor) {
                    m.pos = ((c.0 + dx) as f64, (c.1 + dy) as f64);
                } else if let Some(t) = &m.tween {
                    let k = (t.start.elapsed().as_secs_f64() * 1000.0 / t.ms).min(1.0);
                    let e = if t.fall { k * k } else { k };
                    m.pos = (t.from.0 + (t.to.0 - t.from.0) * e, t.from.1 + (t.to.1 - t.from.1) * e);
                    if k >= 1.0 {
                        m.tween = None;
                    }
                } else if let Some((id, dx, dy)) = m.attach {
                    if let Some(r) = os::frame(id) {
                        m.pos = ((r.0 + dx) as f64, (r.1 + dy) as f64);
                    }
                }
                (m.pos.0.round() as i32, m.pos.1.round() as i32)
            });
            if place != placed {
                placed = place;
                os::place(&window, place);
            }
        } else {
            let place = motion(|m| (m.pos.0.round() as i32, m.pos.1.round() as i32));
            if place != placed {
                placed = place;
                os::place(&window, place);
            }
        }
        if told.elapsed() > Duration::from_millis(if held { 40 } else { 85 }) {
            told = Instant::now();
            if let Some(json) = world(&app, &window, placed) {
                if json != last {
                    let _ = window.eval(format!("window.__world&&window.__world({json})"));
                    last = json;
                }
            }
        }
        if raised.elapsed() > Duration::from_secs(4) {
            raised = Instant::now();
            let _ = window.set_always_on_top(true); // Windows іноді опускає «поверх усіх» вікно
        }
        std::thread::sleep(Duration::from_millis(if moving { 8 } else { 25 }));
    }
}

fn world(app: &tauri::AppHandle, window: &tauri::WebviewWindow, pet: (i32, i32)) -> Option<String> {
    let mon = app.primary_monitor().ok().flatten()?;
    let (a, p, s) = (mon.work_area(), mon.position(), mon.size());
    // власні службові вікна (острівець, сповіщення, оверлеї, сам маскот) — не меблі
    let skip: Vec<isize> = ["pet", "island", "toast", "overlay", "zone"].iter().filter_map(|l| app.get_webview_window(l)).filter_map(|w| os::id(&w)).collect();
    let mut wins = String::new();
    for (id, (x, y, w, h), max) in os::windows(&skip) {
        let _ = write!(wins, "{}{{\"id\":{id},\"x\":{x},\"y\":{y},\"w\":{w},\"h\":{h},\"max\":{max}}}", if wins.is_empty() { "" } else { "," });
    }
    let full = os::fullscreen((p.x, p.y, s.width as i32, s.height as i32), &skip);
    let c = os::cursor().or_else(|| window.cursor_position().ok().map(|c| (c.x as i32, c.y as i32))).unwrap_or((-9999, -9999));
    Some(format!(
        "{{\"area\":{{\"x\":{},\"y\":{},\"w\":{},\"h\":{}}},\"wins\":[{wins}],\"cursor\":{{\"x\":{},\"y\":{}}},\"pet\":{{\"x\":{},\"y\":{}}},\"full\":{full}}}",
        a.position.x, a.position.y, a.size.width, a.size.height, c.0, c.1, pet.0, pet.1
    ))
}

type Rect = (i32, i32, i32, i32); // x, y, ширина, висота

#[cfg(windows)]
mod os {
    use super::Rect;

    #[repr(C)]
    #[derive(Default, Clone, Copy)]
    struct RECT {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }
    #[repr(C)]
    #[derive(Default)]
    struct POINT {
        x: i32,
        y: i32,
    }
    #[link(name = "user32")]
    extern "system" {
        fn EnumWindows(f: extern "system" fn(isize, isize) -> i32, data: isize) -> i32;
        fn IsWindowVisible(h: isize) -> i32;
        fn IsIconic(h: isize) -> i32;
        fn IsZoomed(h: isize) -> i32;
        fn GetWindowLongW(h: isize, index: i32) -> i32;
        fn GetClassNameW(h: isize, buf: *mut u16, len: i32) -> i32;
        fn GetForegroundWindow() -> isize;
        fn GetCursorPos(p: *mut POINT) -> i32;
        fn SetWindowPos(h: isize, after: isize, x: i32, y: i32, w: i32, hh: i32, flags: u32) -> i32;
        fn SetWindowDisplayAffinity(h: isize, affinity: u32) -> i32;
    }
    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmGetWindowAttribute(h: isize, attr: u32, out: *mut core::ffi::c_void, size: u32) -> i32;
    }
    const GWL_EXSTYLE: i32 = -20;
    const WS_EX_TOOLWINDOW: i32 = 0x80;
    const WS_EX_TRANSPARENT: i32 = 0x20;
    const DWMWA_EXTENDED_FRAME_BOUNDS: u32 = 9;
    const DWMWA_CLOAKED: u32 = 14;
    const SWP: u32 = 0x0001 | 0x0004 | 0x0010 | 0x4000; // NOSIZE | NOZORDER | NOACTIVATE | ASYNCWINDOWPOS

    pub fn id(w: &tauri::WebviewWindow) -> Option<isize> {
        w.hwnd().ok().map(|h| h.0 as isize)
    }

    pub fn place(w: &tauri::WebviewWindow, (x, y): (i32, i32)) {
        if let Some(h) = id(w) {
            unsafe { SetWindowPos(h, 0, x, y, 0, 0, SWP) };
        }
    }

    pub fn cursor() -> Option<(i32, i32)> {
        let mut p = POINT::default();
        (unsafe { GetCursorPos(&mut p) } != 0).then_some((p.x, p.y))
    }

    pub fn hide_from_capture(w: &tauri::WebviewWindow, on: bool) {
        if let Some(h) = id(w) {
            unsafe { SetWindowDisplayAffinity(h, if on { 0x11 } else { 0 }) };
        }
    }

    /// Видима рамка вікна без тіні; None — згорнуте, приховане або закрите.
    pub fn frame(h: isize) -> Option<Rect> {
        unsafe {
            if IsWindowVisible(h) == 0 || IsIconic(h) != 0 {
                return None;
            }
            let (mut cloaked, mut r) = (0i32, RECT::default());
            DwmGetWindowAttribute(h, DWMWA_CLOAKED, &mut cloaked as *mut i32 as *mut _, 4);
            if cloaked != 0 || DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, &mut r as *mut RECT as *mut _, 16) != 0 {
                return None;
            }
            Some((r.left, r.top, r.right - r.left, r.bottom - r.top))
        }
    }

    fn shell(h: isize) -> bool {
        let mut buf = [0u16; 64];
        let n = unsafe { GetClassNameW(h, buf.as_mut_ptr(), 64) }.max(0) as usize;
        matches!(String::from_utf16_lossy(&buf[..n]).as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd")
    }

    extern "system" fn collect(h: isize, data: isize) -> i32 {
        unsafe { (*(data as *mut Vec<isize>)).push(h) };
        1
    }

    /// Звичайні вікна програм згори вниз.
    pub fn windows(skip: &[isize]) -> Vec<(isize, Rect, bool)> {
        let mut all: Vec<isize> = Vec::with_capacity(256);
        unsafe { EnumWindows(collect, &mut all as *mut Vec<isize> as isize) };
        all.into_iter()
            .filter(|h| !skip.contains(h) && unsafe { GetWindowLongW(*h, GWL_EXSTYLE) } & (WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT) == 0)
            .filter_map(|h| frame(h).map(|r| (h, r)))
            .filter(|(h, r)| r.2 >= 120 && r.3 >= 60 && !shell(*h))
            .map(|(h, r)| (h, r, unsafe { IsZoomed(h) } != 0))
            .take(24)
            .collect()
    }

    /// Активне вікно займає весь екран разом із панеллю завдань: гра, відео, презентація.
    pub fn fullscreen(m: Rect, skip: &[isize]) -> bool {
        let h = unsafe { GetForegroundWindow() };
        h != 0 && !skip.contains(&h) && !shell(h) && frame(h).is_some_and(|r| r.0 <= m.0 && r.1 <= m.1 && r.0 + r.2 >= m.0 + m.2 && r.1 + r.3 >= m.1 + m.3)
    }
}

#[cfg(not(windows))]
mod os {
    use super::Rect;
    pub fn id(_w: &tauri::WebviewWindow) -> Option<isize> {
        None
    }
    pub fn place(w: &tauri::WebviewWindow, (x, y): (i32, i32)) {
        let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
    }
    pub fn cursor() -> Option<(i32, i32)> {
        None
    }
    pub fn hide_from_capture(_w: &tauri::WebviewWindow, _on: bool) {}
    pub fn frame(_h: isize) -> Option<Rect> {
        None
    }
    pub fn windows(_skip: &[isize]) -> Vec<(isize, Rect, bool)> {
        Vec::new()
    }
    pub fn fullscreen(_m: Rect, _skip: &[isize]) -> bool {
        false
    }
}
