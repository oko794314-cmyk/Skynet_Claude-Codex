// Маскот поверх робочого столу: маленьке прозоре вікно «pet», яке ходить екраном і сидить на вікнах програм.
// Куди йти, вирішує сторінка pet.html; тут — плавний рух, прив'язка до чужого вікна та відомості про екран:
// лише рамки видимих вікон і курсор (без назв і вмісту). Потік живе, поки існує вікно маскота.
use std::fmt::Write;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::Manager;

pub const LABEL: &str = "pet";
const START_W: f64 = 234.0;
const START_H: f64 = 315.0;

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
            .minimizable(false)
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
    if !matches!(action, "pet_move" | "pet_attach" | "pet_grab" | "pet_drop" | "pet_away" | "pet_back" | "pet_size" | "pet_shy" | "pet_ears") {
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
            // сторінка готова (або повернулась): розповісти їй про екран, навіть якщо там нічого не змінилось
            ANEW.store(true, Ordering::SeqCst);
            let _ = window.show();
        }
        "pet_size" => {
            if let (Some(w), Some(h)) = (w, h) {
                let _ = window.set_size(tauri::PhysicalSize::new(w.clamp(80, 1600), h.clamp(80, 1600)));
            }
        }
        // грає музика: слухати гучність колонок, щоб танцювати в такт
        "pet_ears" => EARS.store(on.unwrap_or(false), Ordering::SeqCst),
        // поки агент працює з екраном, маскот не потрапляє в його знімки; решту часу його видно і в записі екрана
        _ => os::hide_from_capture(window, on.unwrap_or(false)),
    }
    Some(Ok(()))
}

static EARS: AtomicBool = AtomicBool::new(false);
static ANEW: AtomicBool = AtomicBool::new(false);

/// Знаходить удари в гучності: різкий стрибок над середнім рівнем останніх секунд. Самого звуку тут немає.
#[derive(Default)]
struct Beat {
    slow: f32,
    fast: f32,
    since: u32,
}
impl Beat {
    /// Одне вимірювання (~40 на секунду); true = удар.
    fn hears(&mut self, level: f32) -> bool {
        let rise = level - self.fast;
        self.fast += (level - self.fast) * 0.5;
        self.slow += (level - self.slow) * 0.03;
        self.since = self.since.saturating_add(1);
        let hit = self.since >= 11 && level > 0.02 && level > self.slow * 1.12 && rise > self.slow * 0.12;
        if hit {
            self.since = 0;
        }
        hit
    }
}

/// Рухає вікно ~60 разів на секунду, лише коли є куди рухати, і кілька разів на секунду розповідає сторінці про екран.
fn live(window: tauri::WebviewWindow, me: u64) {
    let app = window.app_handle().clone();
    let (mut placed, mut told, mut last, mut raised) = ((i32::MIN, 0), Instant::now() - Duration::from_secs(9), String::new(), Instant::now());
    let (mut meter, mut beat, mut heard) = (None, Beat::default(), Instant::now());
    let mut bar = None;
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
            // панель завдань, що ховається сама, виїхала: пет стає під неї, а не лишається поверх
            bar = hidden_bar(&app);
            if let Some(b) = bar {
                os::under(&window, b);
            }
            if ANEW.swap(false, Ordering::SeqCst) {
                last.clear();
            }
            if let Some(json) = world(&app, &window, placed) {
                if json != last {
                    let _ = window.eval(format!("window.__world&&window.__world({json})"));
                    last = json;
                }
            }
        }
        if !EARS.load(Ordering::SeqCst) {
            meter = None;
        } else if heard.elapsed() >= Duration::from_millis(24) {
            heard = Instant::now();
            if meter.is_none() {
                meter = Some(os::Meter::open());
            }
            if meter.as_ref().and_then(|m| m.as_ref()).is_some_and(|m| beat.hears(m.level())) {
                let _ = window.eval("window.__beat&&window.__beat()");
            }
        }
        if bar.is_none() && raised.elapsed() > Duration::from_secs(4) {
            raised = Instant::now();
            let _ = window.set_always_on_top(true); // Windows іноді опускає «поверх усіх» вікно
        }
        std::thread::sleep(Duration::from_millis(if moving { 8 } else { 40 }));
    }
}

/// Згорнуте службове вікно повернути на місце, не забираючи фокуса; `top` — ще й поставити поверх усіх.
pub fn unfold(w: &tauri::WebviewWindow, top: bool) {
    os::unfold(w, top);
}

/// Висунута панель завдань, яка ховається сама (тоді робоча область — увесь екран).
fn hidden_bar(app: &tauri::AppHandle) -> Option<isize> {
    let mon = app.primary_monitor().ok().flatten()?;
    let (a, p, s) = (mon.work_area(), mon.position(), mon.size());
    (a.size.height >= s.height).then(|| os::bar_out(p.y + s.height as i32)).flatten()
}

/// Власні службові вікна (острівець, сповіщення, оверлеї, сніг, сам маскот) — не меблі.
pub fn helpers(app: &tauri::AppHandle) -> Vec<isize> {
    ["pet", "island", "toast", "overlay", "zone", "shot", "quick", "snow"].iter().filter_map(|l| app.get_webview_window(l)).filter_map(|w| os::id(&w)).collect()
}

fn world(app: &tauri::AppHandle, window: &tauri::WebviewWindow, pet: (i32, i32)) -> Option<String> {
    let mon = app.primary_monitor().ok().flatten()?;
    let (a, p, s) = (mon.work_area(), mon.position(), mon.size());
    let skip = helpers(app);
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

/// Чи має вікно звичайну рамку: заголовок або край, за який тягнуть (програми з власним заголовком лишають хоча б його).
#[cfg_attr(not(windows), allow(dead_code))]
fn framed(style: i32, caption: i32, thick: i32) -> bool {
    style & caption == caption || style & thick != 0
}

pub type Rect = (i32, i32, i32, i32); // x, y, ширина, висота

#[cfg(windows)]
pub mod os {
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
        fn ShowWindow(h: isize, how: i32) -> i32;
        fn GetWindowLongW(h: isize, index: i32) -> i32;
        fn GetClassNameW(h: isize, buf: *mut u16, len: i32) -> i32;
        fn GetForegroundWindow() -> isize;
        fn FindWindowW(class: *const u16, title: *const u16) -> isize;
        fn GetCursorPos(p: *mut POINT) -> i32;
        fn GetAsyncKeyState(key: i32) -> i16;
        fn SetWindowPos(h: isize, after: isize, x: i32, y: i32, w: i32, hh: i32, flags: u32) -> i32;
        fn SetWindowDisplayAffinity(h: isize, affinity: u32) -> i32;
    }
    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmGetWindowAttribute(h: isize, attr: u32, out: *mut core::ffi::c_void, size: u32) -> i32;
    }
    const GWL_EXSTYLE: i32 = -20;
    const GWL_STYLE: i32 = -16;
    const WS_CAPTION: i32 = 0x00C0_0000;
    const WS_THICKFRAME: i32 = 0x0004_0000;
    const WS_EX_TOPMOST: i32 = 0x8;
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

    /// Поставити вікно одразу під іншим (обидва лишаються поверх програм), не чіпаючи місця й фокуса.
    pub fn under(w: &tauri::WebviewWindow, above: isize) {
        if let Some(h) = id(w) {
            unsafe { SetWindowPos(h, above, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010 | 0x4000) }; // NOSIZE | NOMOVE | NOACTIVATE | ASYNCWINDOWPOS
        }
    }

    pub fn unfold(w: &tauri::WebviewWindow, top: bool) {
        let Some(h) = id(w) else { return };
        let folded = unsafe { IsIconic(h) } != 0;
        if folded {
            unsafe { ShowWindow(h, 4) }; // SW_SHOWNOACTIVATE
        }
        if folded || top {
            under(w, -1); // HWND_TOPMOST
        }
    }

    /// Панель завдань, якщо вона зараз на екрані (схована лишає внизу смужку в пару пікселів).
    pub fn bar_out(bottom: i32) -> Option<isize> {
        let class: Vec<u16> = "Shell_TrayWnd\0".encode_utf16().collect();
        let h = unsafe { FindWindowW(class.as_ptr(), core::ptr::null()) };
        frame(h).filter(|r| h != 0 && r.1 < bottom - 8).map(|_| h)
    }

    pub fn cursor() -> Option<(i32, i32)> {
        let mut p = POINT::default();
        (unsafe { GetCursorPos(&mut p) } != 0).then_some((p.x, p.y))
    }

    /// Чи натиснута зараз ліва або права кнопка миші (права теж, бо їх можуть поміняти місцями).
    pub fn pressed() -> bool {
        unsafe { GetAsyncKeyState(1) < 0 || GetAsyncKeyState(2) < 0 }
    }

    pub fn hide_from_capture(w: &tauri::WebviewWindow, on: bool) {
        if let Some(h) = id(w) {
            unsafe { SetWindowDisplayAffinity(h, if on { 0x11 } else { 0 }) };
        }
    }

    /// Гучність того, що зараз грає з колонок (IAudioMeterInformation): лише одне число, не звук.
    pub struct Meter(*mut *const [usize; 8]);

    #[repr(C)]
    struct GUID(u32, u16, u16, [u8; 8]);
    #[link(name = "ole32")]
    extern "system" {
        fn CoInitializeEx(reserved: *const core::ffi::c_void, kind: u32) -> i32;
        fn CoCreateInstance(class: *const GUID, outer: *const core::ffi::c_void, context: u32, iid: *const GUID, out: *mut *mut *const [usize; 8]) -> i32;
    }
    const ENUMERATOR: GUID = GUID(0xBCDE0395, 0xE52F, 0x467C, [0x8E, 0x3D, 0xC4, 0x57, 0x92, 0x91, 0x69, 0x2E]);
    const I_ENUMERATOR: GUID = GUID(0xA95664D2, 0x9614, 0x4F35, [0xA7, 0x46, 0xDE, 0x8D, 0xB6, 0x36, 0x17, 0xE6]);
    const I_METER: GUID = GUID(0xC02216F6, 0x8C67, 0x4B5B, [0x9D, 0x00, 0xD0, 0x08, 0xE7, 0x3E, 0x00, 0x64]);
    type Obj = *mut *const [usize; 8];

    unsafe fn release(o: Obj) {
        let f: extern "system" fn(Obj) -> u32 = core::mem::transmute((**o)[2]);
        f(o);
    }

    impl Meter {
        /// Колонки, які Windows вважає основними. Кличе лише потік маскота: у ньому об'єкт і живе.
        pub fn open() -> Option<Meter> {
            unsafe {
                CoInitializeEx(core::ptr::null(), 0);
                let (mut all, mut device, mut meter): (Obj, Obj, Obj) = (core::ptr::null_mut(), core::ptr::null_mut(), core::ptr::null_mut());
                if CoCreateInstance(&ENUMERATOR, core::ptr::null(), 1, &I_ENUMERATOR, &mut all) < 0 || all.is_null() {
                    return None;
                }
                let endpoint: extern "system" fn(Obj, i32, i32, *mut Obj) -> i32 = core::mem::transmute((**all)[4]); // GetDefaultAudioEndpoint
                let found = endpoint(all, 0, 1, &mut device);
                release(all);
                if found < 0 || device.is_null() {
                    return None;
                }
                let activate: extern "system" fn(Obj, *const GUID, u32, *const core::ffi::c_void, *mut Obj) -> i32 = core::mem::transmute((**device)[3]); // Activate
                let made = activate(device, &I_METER, 1, core::ptr::null(), &mut meter);
                release(device);
                (made >= 0 && !meter.is_null()).then_some(Meter(meter))
            }
        }
        pub fn level(&self) -> f32 {
            let mut peak = 0f32;
            unsafe {
                let read: extern "system" fn(Obj, *mut f32) -> i32 = core::mem::transmute((**self.0)[3]); // GetPeakValue
                read(self.0, &mut peak);
            }
            peak
        }
    }
    impl Drop for Meter {
        fn drop(&mut self) {
            unsafe { release(self.0) };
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

    /// Розгорнуте звичайне вікно. Коли панель завдань ховається сама, воно теж накриває весь екран, але це не гра:
    /// ігри й відео на весь екран рамки не мають (браузер на F11 її знімає).
    fn maximized(h: isize) -> bool {
        let style = unsafe { GetWindowLongW(h, GWL_STYLE) };
        super::framed(style, WS_CAPTION, WS_THICKFRAME) && unsafe { IsZoomed(h) } != 0
    }

    /// Найнижче з вікон, що лежать поверх програм: наші службові та панель завдань. Під ним і місце снігу.
    pub fn lowest(ours: &[isize]) -> Option<isize> {
        let mut all: Vec<isize> = Vec::with_capacity(256);
        unsafe { EnumWindows(collect, &mut all as *mut Vec<isize> as isize) };
        all.into_iter().rfind(|h| (ours.contains(h) || taskbar(*h)) && unsafe { GetWindowLongW(*h, GWL_EXSTYLE) } & WS_EX_TOPMOST != 0)
    }

    fn taskbar(h: isize) -> bool {
        let mut buf = [0u16; 64];
        let n = unsafe { GetClassNameW(h, buf.as_mut_ptr(), 64) }.max(0) as usize;
        String::from_utf16_lossy(&buf[..n]) == "Shell_TrayWnd"
    }

    /// Активне вікно займає весь екран разом із панеллю завдань: гра, відео, презентація.
    pub fn fullscreen(m: Rect, skip: &[isize]) -> bool {
        let h = unsafe { GetForegroundWindow() };
        h != 0 && !skip.contains(&h) && !shell(h) && !maximized(h) && frame(h).is_some_and(|r| r.0 <= m.0 && r.1 <= m.1 && r.0 + r.2 >= m.0 + m.2 && r.1 + r.3 >= m.1 + m.3)
    }
}

#[cfg(not(windows))]
pub mod os {
    use super::Rect;
    pub fn id(_w: &tauri::WebviewWindow) -> Option<isize> {
        None
    }
    pub fn place(w: &tauri::WebviewWindow, (x, y): (i32, i32)) {
        let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
    }
    pub fn under(_w: &tauri::WebviewWindow, _above: isize) {}
    pub fn unfold(_w: &tauri::WebviewWindow, _top: bool) {}
    pub fn bar_out(_bottom: i32) -> Option<isize> {
        None
    }
    pub fn lowest(_ours: &[isize]) -> Option<isize> {
        None
    }
    pub fn cursor() -> Option<(i32, i32)> {
        None
    }
    pub struct Meter;
    impl Meter {
        pub fn open() -> Option<Meter> {
            None
        }
        pub fn level(&self) -> f32 {
            0.0
        }
    }
    pub fn pressed() -> bool {
        false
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

#[cfg(test)]
mod tests {
    use super::{framed, Beat};

    #[test]
    fn a_maximized_program_is_not_a_game() {
        let framed = |style: u32| framed(style as i32, 0x00C0_0000, 0x0004_0000);
        assert!(framed(0x15CF_0000)); // розгорнутий Блокнот
        assert!(framed(0x1507_0000)); // програма з власним заголовком
        assert!(!framed(0x9400_0000)); // гра без рамки
        assert!(!framed(0x1500_0000)); // розгорнуте вікно, з якого браузер зняв рамку для F11
    }

    #[test]
    fn hears_every_drum_and_not_the_hum() {
        let mut beat = Beat::default();
        // 120 ударів на хвилину поверх рівного гулу: 40 вимірювань на секунду, удар кожні 20
        let hits = (0..800).filter(|i| beat.hears(if i % 20 < 3 { 0.6 } else { 0.35 })).count();
        assert!((36..=41).contains(&hits), "{hits}");
        let mut quiet = Beat::default();
        assert!((0..400).filter(|_| quiet.hears(0.4)).count() <= 1);
    }
}
