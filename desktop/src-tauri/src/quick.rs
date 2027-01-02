//! Віконце поверх усіх програм біля курсора (desktop/ui/quick.html) і кнопки миші, яким людина призначила дії.
//!
//! Вікно прозоре, на весь монітор, де зараз курсор: сторінка сама малює картку поруч із ним, клік повз картку її закриває.
//! Перед показом запам'ятовуємо програму, в якій людина працює, а після закриття повертаємо їй фокус: саме туди
//! ядро потім вставляє результат.

use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};

use tauri::Manager;

/// Програма, яка була попереду до нашого вікна (HWND), 0 = невідомо.
static BEFORE: AtomicIsize = AtomicIsize::new(0);

pub fn open(handle: tauri::AppHandle, url: &str, token: &str) {
    let target = format!("{url}/ui/quick.html#skapi={url}&sktoken={token}");
    let h = handle.clone();
    let _ = handle.run_on_main_thread(move || {
        if h.get_webview_window("quick").is_some() {
            return;
        }
        let Ok(parsed) = target.parse() else { return };
        let _ = tauri::WebviewWindowBuilder::new(&h, "quick", tauri::WebviewUrl::External(parsed))
            .title("Skynet quick")
            .minimizable(false)
            .visible(false)
            .transparent(true)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .focused(false)
            .shadow(false)
            .build();
    });
}

/// На монітор під курсором; сторінка дізнається режим і місце курсора у вікні (фізичні пікселі).
/// `held` = кільце відкрито кнопкою миші, яку людина ще тримає.
pub fn show(app: &tauri::AppHandle, mode: &str, held: bool) {
    let Some(w) = app.get_webview_window("quick") else { return };
    let Ok(cur) = app.cursor_position() else { return };
    let mons = app.available_monitors().unwrap_or_default();
    let here = mons.iter().find(|m| {
        let (p, s) = (m.position(), m.size());
        cur.x >= p.x as f64 && cur.y >= p.y as f64 && cur.x < (p.x + s.width as i32) as f64 && cur.y < (p.y + s.height as i32) as f64
    });
    let Some(mon) = here.cloned().or_else(|| app.primary_monitor().ok().flatten()) else { return };
    if !w.is_visible().unwrap_or(false) {
        BEFORE.store(win::front(), Ordering::SeqCst);
    }
    let pos = *mon.position();
    // сторінка малює режим, поки вікно ще сховане: так не видно попередньої картки
    let _ = w.eval(format!(
        "window.SkQuick&&SkQuick.open({mode:?},{},{},{held})",
        cur.x as i32 - pos.x,
        cur.y as i32 - pos.y
    ));
    let _ = w.set_position(pos);
    let _ = w.set_size(*mon.size());
    let _ = w.set_ignore_cursor_events(false);
    let _ = w.show();
    let _ = w.set_always_on_top(true);
    let _ = w.set_focus();
}

pub fn hide(app: &tauri::AppHandle) {
    let Some(w) = app.get_webview_window("quick") else { return };
    // фокус повертаємо лише тоді, коли він справді наш: якщо людина вже перейшла в інше вікно, не чіпаємо
    #[cfg(windows)]
    if w.hwnd().map(|h| h.0 as isize).ok() == Some(win::front()) {
        win::to_front(BEFORE.load(Ordering::SeqCst));
    }
    let _ = w.hide();
}

static HOOK: AtomicBool = AtomicBool::new(false);

/// Таблиця кнопок від ядра (skynet_core/quick/binds.py): «hold=170;games=0;back:hold=ring;middle:click=fire».
pub fn mouse(app: &tauri::AppHandle, map: &str) {
    let some = win::set_map(map);
    if some && !HOOK.swap(true, Ordering::SeqCst) {
        win::watch(app.clone());
    }
}

/// Дія не кільце: її знає ядро, сторінка лише передає, що натиснуто.
#[cfg_attr(not(windows), allow(dead_code))]
fn fire(app: &tauri::AppHandle, on: &str) {
    if let Some(w) = app.get_webview_window("quick") {
        let _ = w.eval(format!("window.SkQuick&&SkQuick.fire({on:?})"));
    }
}

/// Кнопку відпустили: сторінка сама знає, над яким пунктом курсор.
#[cfg_attr(not(windows), allow(dead_code))]
fn released(app: &tauri::AppHandle) {
    let (Some(w), Ok(cur)) = (app.get_webview_window("quick"), app.cursor_position()) else { return };
    let Ok(pos) = w.outer_position() else { return };
    let _ = w.eval(format!("window.SkQuick&&SkQuick.release({},{})", cur.x as i32 - pos.x, cur.y as i32 - pos.y));
}

#[cfg(windows)]
mod win {
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
    use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
    use std::sync::OnceLock;
    use std::time::{Duration, Instant};

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct Rect {
        l: i32,
        t: i32,
        r: i32,
        b: i32,
    }
    #[repr(C)]
    struct MonitorInfo {
        size: u32,
        monitor: Rect,
        work: Rect,
        flags: u32,
    }
    #[repr(C)]
    struct MouseHook {
        x: i32,
        y: i32,
        data: u32,
        flags: u32,
        time: u32,
        extra: usize,
    }
    #[repr(C)]
    struct Msg {
        hwnd: isize,
        message: u32,
        w: usize,
        l: isize,
        time: u32,
        x: i32,
        y: i32,
        private: u32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetForegroundWindow() -> isize;
        fn SetForegroundWindow(h: isize) -> i32;
        fn IsWindow(h: isize) -> i32;
        fn GetClassNameW(h: isize, buf: *mut u16, n: i32) -> i32;
        fn GetWindowRect(h: isize, r: *mut Rect) -> i32;
        fn MonitorFromWindow(h: isize, flags: u32) -> isize;
        fn GetMonitorInfoW(m: isize, i: *mut MonitorInfo) -> i32;
        fn SetWindowsHookExW(id: i32, f: unsafe extern "system" fn(i32, usize, isize) -> isize, m: *const c_void, thread: u32) -> isize;
        fn CallNextHookEx(h: isize, code: i32, w: usize, l: isize) -> isize;
        fn GetMessageW(m: *mut Msg, h: isize, a: u32, b: u32) -> i32;
        fn mouse_event(flags: u32, dx: i32, dy: i32, data: u32, extra: usize);
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetModuleHandleW(name: *const u16) -> *const c_void;
    }

    /// Кнопки за номером: 1 назад, 2 вперед, 3 коліщатко.
    const NAMES: [&str; 4] = ["", "back", "forward", "middle"];
    const NONE: u32 = 0;
    const RING: u32 = 1;
    const FIRE: u32 = 2;

    /// Що робить кнопка: по 2 біти на утримування й на клік, зсув 4 біти на кнопку.
    static MAP: AtomicU32 = AtomicU32::new(0);
    static GAMES: AtomicBool = AtomicBool::new(false);
    /// Коротше за це = звичайний клік: якщо на клік нічого не призначено, повертаємо його програмі.
    static HOLD_MS: AtomicU64 = AtomicU64::new(170);
    /// Кнопки, натискання яких ми забрали собі (біт на кнопку): їхнє відпускання теж наше.
    static TAKEN: AtomicU32 = AtomicU32::new(0);
    static TX: OnceLock<Sender<(u32, bool)>> = OnceLock::new();

    fn act(button: u32, hold: bool) -> u32 {
        MAP.load(Ordering::SeqCst) >> (button * 4 + if hold { 0 } else { 2 }) & 3
    }

    pub fn front() -> isize {
        unsafe { GetForegroundWindow() }
    }

    pub fn to_front(h: isize) {
        unsafe {
            if h != 0 && IsWindow(h) != 0 {
                SetForegroundWindow(h);
            }
        }
    }

    /// Повертає, чи призначено хоч щось.
    pub fn set_map(text: &str) -> bool {
        let mut map = 0;
        for part in text.split(';') {
            let Some((key, value)) = part.split_once('=') else { continue };
            match key {
                "hold" => HOLD_MS.store(value.parse().unwrap_or(170), Ordering::SeqCst),
                "games" => GAMES.store(value == "1", Ordering::SeqCst),
                _ => {
                    let Some((name, how)) = key.split_once(':') else { continue };
                    let Some(button) = NAMES.iter().skip(1).position(|n| *n == name) else { continue };
                    let what = if value == "ring" { RING } else { FIRE };
                    map |= what << ((button as u32 + 1) * 4 + if how == "hold" { 0 } else { 2 });
                }
            }
        }
        MAP.store(map, Ordering::SeqCst);
        map != 0
    }

    /// Гра чи відео на весь екран: там кнопки зайняті своїм, без дозволу в налаштуваннях не втручаємось.
    fn fullscreen() -> bool {
        unsafe {
            let h = GetForegroundWindow();
            if h == 0 {
                return false;
            }
            let mut name = [0u16; 32];
            let n = GetClassNameW(h, name.as_mut_ptr(), 32).max(0) as usize;
            let class = String::from_utf16_lossy(&name[..n]);
            if class == "Progman" || class == "WorkerW" {
                return false; // робочий стіл
            }
            let mut r = Rect::default();
            let mut i = MonitorInfo { size: std::mem::size_of::<MonitorInfo>() as u32, monitor: Rect::default(), work: Rect::default(), flags: 0 };
            GetWindowRect(h, &mut r) != 0
                && GetMonitorInfoW(MonitorFromWindow(h, 2), &mut i) != 0
                // розгорнуте вікно виступає за край на товщину рамки, повноекранне збігається з монітором точно
                && (r.l, r.t, r.r, r.b) == (i.monitor.l, i.monitor.t, i.monitor.r, i.monitor.b)
        }
    }

    /// (кнопка, натиснуто) або None, якщо подія не про наші кнопки.
    fn button(w: usize, data: u32) -> Option<(u32, bool)> {
        match w {
            0x020B => Some((data >> 16, true)),
            0x020C => Some((data >> 16, false)),
            0x0207 => Some((3, true)),
            0x0208 => Some((3, false)),
            _ => None,
        }
        .filter(|(b, _)| (1..=3).contains(b))
    }

    unsafe extern "system" fn hook(code: i32, w: usize, l: isize) -> isize {
        // Windows чекає на відповідь із кожним рухом миші: тут лише перевірка й повідомлення іншому потоку
        if code == 0 {
            let m = &*(l as *const MouseHook);
            // flags & 1: клік надіслала програма, зокрема ми самі
            if let Some((b, down)) = button(w, m.data).filter(|_| m.flags & 1 == 0) {
                let bit = 1 << b;
                let ours = if down {
                    MAP.load(Ordering::SeqCst) >> (b * 4) & 15 != 0 && (GAMES.load(Ordering::SeqCst) || !fullscreen())
                } else {
                    TAKEN.load(Ordering::SeqCst) & bit != 0
                };
                if ours {
                    if down { TAKEN.fetch_or(bit, Ordering::SeqCst) } else { TAKEN.fetch_and(!bit, Ordering::SeqCst) };
                    if let Some(tx) = TX.get() {
                        let _ = tx.send((b, down));
                    }
                    return 1;
                }
            }
        }
        CallNextHookEx(0, code, w, l)
    }

    /// Віддаємо програмі той самий клік, який забрали.
    fn give_back(b: u32) {
        let (down, up, data) = if b == 3 { (0x0020, 0x0040, 0) } else { (0x0080, 0x0100, b) };
        unsafe {
            mouse_event(down, 0, 0, data, 0);
            mouse_event(up, 0, 0, data, 0);
        }
    }

    /// Чекає, поки відпустять саме цю кнопку; Ok(false) = час вийшов, а її ще тримають.
    fn let_go(rx: &Receiver<(u32, bool)>, b: u32, within: Option<Duration>) -> Result<bool, ()> {
        let end = within.map(|d| Instant::now() + d);
        loop {
            let got = match end {
                None => rx.recv().map_err(|_| RecvTimeoutError::Disconnected),
                Some(end) => rx.recv_timeout(end.saturating_duration_since(Instant::now())),
            };
            match got {
                Ok((other, false)) if other == b => return Ok(true),
                Ok(_) => {} // інша кнопка, поки тримають цю: не наша жестова пара
                Err(RecvTimeoutError::Timeout) => return Ok(false),
                Err(RecvTimeoutError::Disconnected) => return Err(()),
            }
        }
    }

    pub fn watch(app: tauri::AppHandle) {
        let (tx, rx) = channel::<(u32, bool)>();
        if TX.set(tx).is_err() {
            return;
        }
        std::thread::spawn(move || unsafe {
            if SetWindowsHookExW(14, hook, GetModuleHandleW(std::ptr::null()), 0) == 0 {
                return; // без хука кнопки працюють як завжди
            }
            let mut m: Msg = std::mem::zeroed();
            while GetMessageW(&mut m, 0, 0, 0) > 0 {}
        });
        std::thread::spawn(move || {
            while let Ok((b, down)) = rx.recv() {
                if !down {
                    continue;
                }
                let (held, click) = (act(b, true), act(b, false));
                let name = NAMES[b as usize];
                let short = if held == NONE {
                    true // на утримування нічого немає: клік діє одразу
                } else {
                    match let_go(&rx, b, Some(Duration::from_millis(HOLD_MS.load(Ordering::SeqCst)))) {
                        Ok(up) => up,
                        Err(()) => return,
                    }
                };
                if short {
                    match click {
                        RING => super::show(&app, "ring", false),
                        FIRE => super::fire(&app, &format!("mouse:{name}:click")),
                        _ => give_back(b),
                    }
                } else if held == RING {
                    super::show(&app, "ring", true);
                    if let_go(&rx, b, None).is_err() {
                        return;
                    }
                    super::released(&app);
                } else {
                    super::fire(&app, &format!("mouse:{name}:hold"));
                }
            }
        });
    }
}

#[cfg(not(windows))]
mod win {
    pub fn front() -> isize {
        0
    }
    pub fn set_map(_: &str) -> bool {
        false
    }
    pub fn watch(_: tauri::AppHandle) {}
}
