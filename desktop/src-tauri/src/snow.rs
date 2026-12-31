// Новорічний сніг: прозоре вікно «snow» над робочою областю екрана, наскрізне для миші всюди, крім куль
// і смужки снігу, з яких людина ліпить (їх називає сторінка через snow_hit, пильнує watch_island у main.rs).
// Сам сніг рахує й малює сторінка snow.html; тут — рамки видимих вікон і курсор (без назв і вмісту)
// та пауза, коли гра чи відео займає весь екран. Потік живе, поки існує вікно снігу.
use std::fmt::Write;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, Instant};

use tauri::Manager;

use crate::pet::{self, os, Rect};

pub const LABEL: &str = "snow";
/// Кожне нове вікно снігу має свій номер: потік старого вікна бачить чужий номер і завершується.
static GENERATION: AtomicU64 = AtomicU64::new(0);
/// Поки агент працює з екраном, снігу немає в його знімках.
static SHY: AtomicBool = AtomicBool::new(false);

pub fn open(handle: tauri::AppHandle, url: &str) {
    let target = format!("{url}/ui/snow.html");
    let h = handle.clone();
    let _ = handle.run_on_main_thread(move || {
        if h.get_webview_window(LABEL).is_some() {
            return;
        }
        let Ok(parsed) = target.parse() else { return };
        let built = tauri::WebviewWindowBuilder::new(&h, LABEL, tauri::WebviewUrl::External(parsed))
            .title("Skynet snow")
            .minimizable(false)
            .position(-4000.0, -4000.0) // на місце його ставить потік
            .transparent(true)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .focusable(false)
            .focused(false)
            .shadow(false)
            .build();
        if let Ok(w) = built {
            let _ = w.set_ignore_cursor_events(true);
            os::hide_from_capture(&w, SHY.load(Ordering::SeqCst));
            let me = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
            std::thread::spawn(move || live(w, me));
        }
    });
}

pub fn close(app: &tauri::AppHandle) {
    // вимкнений сніг не лишає по собі нічого: ні вікна, ні потоку, ні відеопам'яті
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.destroy();
    }
}

/// Агент працює мишею сам: сніг йому не заважає.
pub fn hands_off() -> bool {
    SHY.load(Ordering::SeqCst)
}

pub fn shy(app: &tauri::AppHandle, on: bool) {
    SHY.store(on, Ordering::SeqCst);
    if let Some(w) = app.get_webview_window(LABEL) {
        os::hide_from_capture(&w, on);
    }
}

/// Де стояти снігу: робоча область монітора (без панелі завдань). Вікно ніколи не рівне всьому екрану,
/// інакше Windows вважатиме його повноекранною програмою.
fn place(area: Rect, screen: Rect) -> Rect {
    if area.2 >= screen.2 && area.3 >= screen.3 { (area.0, area.1, area.2, area.3 - 1) } else { area }
}

/// Повідомлення сторінці: лише те, що змінилось.
fn news(wins: Option<&[(isize, Rect)]>, cursor: Option<(i32, i32)>, at: Rect) -> String {
    let mut out = String::from("{");
    if let Some(wins) = wins {
        out.push_str("w:[");
        for (id, (x, y, w, h)) in wins {
            let _ = write!(out, "[{id},{},{},{w},{h}],", x - at.0, y - at.1);
        }
        out.push_str("],");
    }
    if let Some((x, y)) = cursor {
        let _ = write!(out, "c:[{},{}]", x - at.0, y - at.1);
    }
    out.push('}');
    out
}

fn live(window: tauri::WebviewWindow, me: u64) {
    let app = window.app_handle().clone();
    let long_ago = Instant::now() - Duration::from_secs(60);
    let (mut at, mut full): (Rect, bool) = ((0, 0, 0, 0), false);
    let (mut wins, mut cursor): (Vec<(isize, Rect)>, (i32, i32)) = (Vec::new(), (i32::MIN, 0));
    let (mut looked, mut raised, mut told) = (long_ago, long_ago, long_ago);
    loop {
        if GENERATION.load(Ordering::SeqCst) != me || app.get_webview_window(LABEL).is_none() {
            return;
        }
        let mut moved = false;
        if looked.elapsed() > Duration::from_millis(if full { 700 } else { 140 }) {
            looked = Instant::now();
            // перелік вікон — кілька разів на секунду; рамки вже відомих — щоразу, щоб сніг не відставав від вікна
            let Some(mon) = app.primary_monitor().ok().flatten() else { std::thread::sleep(Duration::from_millis(500)); continue };
            let (a, p, s) = (mon.work_area(), mon.position(), mon.size());
            let screen = (p.x, p.y, s.width as i32, s.height as i32);
            let skip = pet::helpers(&app);
            let now_full = os::fullscreen(screen, &skip);
            if now_full != full {
                full = now_full;
                let _ = window.eval(format!("window.__snowRest&&window.__snowRest({full})"));
                let _ = if full { window.hide() } else { window.show() };
                raised = long_ago;
            }
            let want = place((a.position.x, a.position.y, a.size.width as i32, a.size.height as i32), screen);
            if want != at {
                at = want;
                let _ = window.set_position(tauri::PhysicalPosition::new(at.0, at.1));
                let _ = window.set_size(tauri::PhysicalSize::new(at.2.max(1) as u32, at.3.max(1) as u32));
                moved = true;
            }
            if !full {
                let list: Vec<(isize, Rect)> = os::windows(&skip).into_iter().map(|(id, r, _)| (id, r)).collect();
                if list != wins {
                    wins = list;
                    moved = true;
                }
            }
        }
        if full {
            if told.elapsed() > Duration::from_secs(3) {
                told = Instant::now();
                let _ = window.eval("window.__snowRest&&window.__snowRest(true)"); // сторінка могла завантажитись уже після паузи
            }
            std::thread::sleep(Duration::from_millis(350));
            continue;
        }
        for (id, r) in wins.iter_mut() {
            if let Some(now) = os::frame(*id) {
                moved |= now != *r;
                *r = now;
            }
        }
        // сторінка могла ще не завантажитись: раз на кілька секунд кажемо все заново
        if told.elapsed() > Duration::from_secs(3) {
            told = Instant::now();
            moved = true;
        }
        let c = os::cursor().unwrap_or(cursor);
        if moved || c != cursor {
            cursor = c;
            let _ = window.eval(format!("window.__snow&&window.__snow({})", news(moved.then_some(&wins[..]), Some(c), at)));
        }
        if raised.elapsed() > Duration::from_secs(4) {
            raised = Instant::now();
            // сніг — під острівцем, маскотом, сповіщеннями й панеллю завдань (вона може виїжджати знизу), але над програмами
            let mut ours = pet::helpers(&app);
            ours.retain(|h| Some(*h) != os::id(&window));
            match os::lowest(&ours) {
                Some(above) => os::under(&window, above),
                None => {
                    let _ = window.set_always_on_top(true);
                }
            }
        }
        std::thread::sleep(Duration::from_millis(33)); // сніг малюється 30 разів на секунду: частіше питати нема чого
    }
}

#[cfg(test)]
mod tests {
    use super::{news, place};

    #[test]
    fn never_covers_the_whole_screen() {
        let screen = (0, 0, 1920, 1080);
        assert_eq!(place((0, 0, 1920, 1032), screen), (0, 0, 1920, 1032));
        assert_eq!(place(screen, screen), (0, 0, 1920, 1079)); // панель завдань ховається сама
    }

    #[test]
    fn tells_only_what_changed_from_its_own_corner() {
        let wins = [(7isize, (110, 60, 300, 200))];
        assert_eq!(news(Some(&wins), Some((15, 25)), (10, 20, 900, 700)), "{w:[[7,100,40,300,200],],c:[5,5]}");
        assert_eq!(news(None, Some((15, 25)), (10, 20, 900, 700)), "{c:[5,5]}");
    }
}
