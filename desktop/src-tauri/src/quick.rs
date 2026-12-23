//! Віконце поверх усіх програм біля курсора (desktop/ui/quick.html) і бокова кнопка миші, що відкриває кільце команд.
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

pub fn button(app: &tauri::AppHandle, which: i32) {
    win::set_button(which);
    if which > 0 && !HOOK.swap(true, Ordering::SeqCst) {
        win::watch_button(app.clone());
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
    use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU32, Ordering};
    use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
    use std::sync::OnceLock;
    use std::time::Duration;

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

    const XDOWN: usize = 0x020B;
    const XUP: usize = 0x020C;
    /// Коротше за це = звичайний клік «Назад/Вперед», його повертаємо програмі.
    const HOLD: Duration = Duration::from_millis(170);

    static BUTTON: AtomicI32 = AtomicI32::new(0);
    static HELD: AtomicBool = AtomicBool::new(false);
    static WHICH: AtomicU32 = AtomicU32::new(0);
    static TX: OnceLock<Sender<bool>> = OnceLock::new();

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

    pub fn set_button(which: i32) {
        BUTTON.store(which, Ordering::SeqCst);
    }

    /// Гра чи відео на весь екран: там бокові кнопки зайняті своїм, не втручаємось.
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

    unsafe extern "system" fn hook(code: i32, w: usize, l: isize) -> isize {
        // Windows чекає на відповідь із кожним рухом миші: тут лише перевірка й повідомлення іншому потоку
        if code == 0 && (w == XDOWN || w == XUP) {
            let m = &*(l as *const MouseHook);
            let which = m.data >> 16;
            let ours = m.flags & 1 == 0 && which as i32 == BUTTON.load(Ordering::SeqCst); // flags & 1: клік надіслала програма, зокрема ми
            if ours && w == XDOWN && !fullscreen() {
                WHICH.store(which, Ordering::SeqCst);
                HELD.store(true, Ordering::SeqCst);
                if let Some(tx) = TX.get() {
                    let _ = tx.send(true);
                }
                return 1;
            }
            if w == XUP && which == WHICH.load(Ordering::SeqCst) && HELD.swap(false, Ordering::SeqCst) {
                if let Some(tx) = TX.get() {
                    let _ = tx.send(false);
                }
                return 1;
            }
        }
        CallNextHookEx(0, code, w, l)
    }

    pub fn watch_button(app: tauri::AppHandle) {
        let (tx, rx) = channel::<bool>();
        if TX.set(tx).is_err() {
            return;
        }
        std::thread::spawn(move || unsafe {
            if SetWindowsHookExW(14, hook, GetModuleHandleW(std::ptr::null()), 0) == 0 {
                return; // без хука бокова кнопка працює як завжди
            }
            let mut m: Msg = std::mem::zeroed();
            while GetMessageW(&mut m, 0, 0, 0) > 0 {}
        });
        std::thread::spawn(move || {
            while let Ok(down) = rx.recv() {
                if !down {
                    continue;
                }
                match rx.recv_timeout(HOLD) {
                    Ok(_) => unsafe {
                        // коротке натискання: віддаємо програмі той самий клік
                        let b = WHICH.load(Ordering::SeqCst);
                        mouse_event(0x0080, 0, 0, b, 0);
                        mouse_event(0x0100, 0, 0, b, 0);
                    },
                    Err(RecvTimeoutError::Timeout) => {
                        super::show(&app, "ring", true);
                        if rx.recv().is_err() {
                            return;
                        }
                        super::released(&app);
                    }
                    Err(RecvTimeoutError::Disconnected) => return,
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
    pub fn set_button(_: i32) {}
    pub fn watch_button(_: tauri::AppHandle) {}
}
