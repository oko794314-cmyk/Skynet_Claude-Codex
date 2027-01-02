//! Skynet живе довше за своє вікно: хрестик лише ховає його, а острівець, клавіші й кнопки миші працюють далі.
//! Повернути вікно чи вийти зовсім можна зі значка біля годинника. Друга копія не стартує, а показує першу.

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::Manager;

/// Чи лишатися після хрестика (Налаштування → Вигляд і вікно).
pub static STAY: AtomicBool = AtomicBool::new(true);
/// Значок справді є: без нього сховане вікно не було б як повернути.
static HERE: AtomicBool = AtomicBool::new(false);
static TOLD: AtomicBool = AtomicBool::new(false);

pub fn stays(app: &tauri::AppHandle) -> bool {
    // острівця ще немає, поки ядро не відповіло: тоді хрестик закриває, як у звичайної програми
    STAY.load(Ordering::SeqCst) && HERE.load(Ordering::SeqCst) && app.get_webview_window("quick").is_some()
}

pub fn show_main(app: &tauri::AppHandle) {
    if let Some(m) = app.get_webview_window("main") {
        let _ = m.show();
        let _ = m.unminimize();
        let _ = m.set_focus();
    }
}

pub fn toggle_main(app: &tauri::AppHandle) {
    let Some(m) = app.get_webview_window("main") else { return };
    if m.is_visible().unwrap_or(false) && !m.is_minimized().unwrap_or(false) && m.is_focused().unwrap_or(false) {
        let _ = m.hide();
    } else {
        show_main(app);
    }
}

/// Перший раз за запуск кажемо, куди поділося вікно.
pub fn told(app: &tauri::AppHandle) {
    if !TOLD.swap(true, Ordering::SeqCst) {
        if let Some(o) = app.get_webview_window("overlay") {
            let _ = o.eval("window.SkOverlay&&SkOverlay.event({type:'captions',state:'note',text:'SkyNet працює далі. Вікно й вихід: значок біля годинника'})");
        }
    }
}

pub fn start(app: &tauri::AppHandle) {
    if build(app).is_ok() {
        HERE.store(true, Ordering::SeqCst);
    }
    watch_second(app.clone());
}

fn build(app: &tauri::AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Відкрити SkyNet", true, None::<&str>)?;
    let line = MenuItem::with_id(app, "ask", "Спитати", true, None::<&str>)?;
    let isle = MenuItem::with_id(app, "isle", "Повернути острівець", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Вийти зовсім", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &line, &isle, &PredefinedMenuItem::separator(app)?, &quit])?;
    let mut tray = TrayIconBuilder::with_id("skynet")
        .tooltip("SkyNet")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id().as_ref() {
            "open" => show_main(app),
            "ask" => crate::quick::show(app, "ask", false),
            "isle" => {
                if let Some(m) = app.get_webview_window("main") {
                    let _ = m.eval("window.__isleBack&&window.__isleBack()");
                }
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                show_main(tray.app_handle());
            }
        });
    let Some(icon) = app.default_window_icon() else {
        return Err(tauri::Error::InvalidIcon(std::io::Error::other("немає значка"))); // невидимий значок гірший за жодного
    };
    tray = tray.icon(icon.clone());
    tray.build(app)?;
    Ok(())
}

#[cfg(windows)]
mod one {
    use std::ffi::c_void;

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateEventW(sec: *const c_void, manual: i32, initial: i32, name: *const u16) -> isize;
        fn SetEvent(h: isize) -> i32;
        fn WaitForSingleObject(h: isize, ms: u32) -> u32;
        fn GetLastError() -> u32;
    }
    #[link(name = "user32")]
    extern "system" {
        fn AllowSetForegroundWindow(pid: u32) -> i32;
    }
    const ALREADY: u32 = 183;

    /// Подія Windows з нашим ім'ям і чи вона вже була (її тримає перша копія).
    pub fn event() -> (isize, bool) {
        let name: Vec<u16> = "Local\\SkynetShowWindow\0".encode_utf16().collect();
        unsafe {
            let h = CreateEventW(std::ptr::null(), 0, 0, name.as_ptr());
            (h, h != 0 && GetLastError() == ALREADY)
        }
    }

    pub fn call(h: isize) {
        unsafe {
            AllowSetForegroundWindow(u32::MAX); // щоб перша копія змогла вийти наперед
            SetEvent(h);
        }
    }

    pub fn wait(h: isize) -> bool {
        unsafe { WaitForSingleObject(h, u32::MAX) == 0 }
    }
}

#[cfg(windows)]
static EVENT: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);

/// false = інша копія вже працює, її попросили показатися.
pub fn first() -> bool {
    #[cfg(windows)]
    {
        let (h, was) = one::event();
        if was {
            one::call(h);
            return false;
        }
        EVENT.store(h, Ordering::SeqCst);
    }
    true
}

fn watch_second(app: tauri::AppHandle) {
    #[cfg(windows)]
    std::thread::spawn(move || {
        let h = EVENT.load(Ordering::SeqCst);
        while h != 0 && one::wait(h) {
            let a = app.clone();
            let _ = app.run_on_main_thread(move || show_main(&a));
        }
    });
    #[cfg(not(windows))]
    let _ = app;
}
