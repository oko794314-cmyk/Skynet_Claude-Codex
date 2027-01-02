use std::{
    borrow::Cow,
    env, fs,
    path::{Path, PathBuf},
    process::Command,
    sync::{
        atomic::{AtomicBool, AtomicU8, Ordering::SeqCst},
        Arc, Mutex,
    },
    thread,
    time::Duration,
};

use include_dir::{include_dir, Dir};
use serde::Deserialize;
use serde_json::{json, Value};
use tao::{
    dpi::{LogicalSize, PhysicalPosition},
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy},
    platform::windows::{IconExtWindows, WindowBuilderExtWindows},
    window::{Icon, WindowBuilder},
};
use work::{Index, Progress};
use wry::{http, WebContext, WebViewBuilder, WebViewBuilderExtWindows};

use crate::win;

static UI: Dir = include_dir!("$CARGO_MANIFEST_DIR/ui");
const FONTS: [(&str, &[u8]); 3] = [
    ("cyrillic.woff2", include_bytes!("../../../desktop/ui/v2/core/onest-cyrillic-wght-normal.woff2")),
    ("latin.woff2", include_bytes!("../../../desktop/ui/v2/core/onest-latin-wght-normal.woff2")),
    ("latin-ext.woff2", include_bytes!("../../../desktop/ui/v2/core/onest-latin-ext-wght-normal.woff2")),
];
const HOME: &str = "http://skynet.localhost/";
const ALREADY: &str = "Встановлювач Скайнета вже відкрито";

/// What is being done now. Unpacking can be cancelled, replacing the files cannot.
const IDLE: u8 = 0;
const UNPACK: u8 = 1;
const SWAP: u8 = 2;
const CANCEL: u8 = 3;

struct Job {
    setup: PathBuf,
    index: Option<Index>, // None when uninstalling
    dir: Mutex<PathBuf>,
    update: bool,
    old: Option<PathBuf>, // where Skynet is now, when it is
    lang: Mutex<String>,
    stage: AtomicU8,
    progress: Progress,
}

#[derive(Deserialize)]
#[serde(tag = "do", rename_all = "lowercase")]
enum Ask {
    Ready,
    Drag,
    Min,
    Close,
    Pick,
    Install { disk: Option<char>, lang: Option<String> },
    Apply { autostart: bool, shortcut: bool, pet: Option<bool>, sky: Option<String>, lang: Option<String>, account: Option<String>, open: bool },
    Remove { memory: bool, keys: bool },
}

enum Do {
    Ask(Ask),
    Js(Value),
    Show,
    Quit,
}

pub fn main() -> i32 {
    let args: Vec<String> = env::args().skip(1).collect();
    let quiet = args.iter().any(|a| a.eq_ignore_ascii_case("/s"));
    let after = |name: &str| args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).map(PathBuf::from);
    let me = env::current_exe().unwrap_or_default();

    if me.file_stem().is_some_and(|n| n.to_string_lossy().to_lowercase().starts_with("uninstall")) {
        return step_aside(&me, quiet);
    }
    let bye = after("--bye");
    let Some(setup) = after("--setup").or_else(|| bye.as_ref().map(|_| PathBuf::new())) else { return 2 };
    if !win::alone() {
        if !quiet { win::tell(ALREADY, false); }
        return 3;
    }
    let index = match &bye {
        Some(_) => None,
        None => match work::index(&setup) {
            Ok(i) => Some(i),
            Err(e) => {
                if !quiet { win::tell(&e.to_string(), true); }
                return 4;
            }
        },
    };
    let there = win::installed();
    let asked = args.iter().find_map(|a| a.strip_prefix("/D=")).map(PathBuf::from);
    let update = bye.is_none() && asked.is_none() && there.is_some();
    let old = there.clone().filter(|_| update);
    let dir = bye.clone().or(asked).or(there).unwrap_or_else(win::default_folder);
    let job = Arc::new(Job { setup, index, dir: dir.into(), update, old, lang: win::language().unwrap_or_default().into(), stage: IDLE.into(), progress: Default::default() });

    let code = if quiet { silent(&job) } else { window(job.clone()).unwrap_or_else(|e| without_window(&job, &e)) };
    if bye.is_some() {
        if let Some(d) = me.parent() { win::remove_later(d); }
    }
    code
}

/// A running program cannot delete itself, so it goes on from a copy.
fn step_aside(me: &Path, quiet: bool) -> i32 {
    let dir = me.parent().unwrap_or(Path::new(""));
    let temp = env::temp_dir().join(format!("skynet-bye-{}", std::process::id()));
    let copy = || -> std::io::Result<()> {
        work::remove(&temp)?;
        fs::create_dir_all(&temp)?;
        fs::copy(me, temp.join("window.exe"))?;
        if dir.join("WebView2Loader.dll").exists() { // only a mingw build has it
            fs::copy(dir.join("WebView2Loader.dll"), temp.join("WebView2Loader.dll"))?;
        }
        let mut c = Command::new(temp.join("window.exe"));
        c.arg("--bye").arg(dir).current_dir(&temp);
        if quiet { c.arg("/S"); }
        c.spawn().map(|_| ())
    };
    match copy() {
        Ok(()) => 0,
        Err(e) => {
            if !quiet { win::tell(&format!("Не вдалося почати видалення: {e}"), true); }
            1
        }
    }
}

fn silent(job: &Job) -> i32 {
    let dir = job.dir.lock().unwrap().clone();
    let r = match job.index {
        Some(_) => {
            job.stage.store(UNPACK, SeqCst);
            install(job, &dir, |_| ())
        }
        None => uninstall(&dir, true, true),
    };
    if job.index.is_some() && dir.join("Skynet.exe").exists() {
        let _ = win::open_app(&dir); // also after a failure: the old version is still in place
    }
    r.map(|_| 0).unwrap_or(1)
}

/// WebView2 would not start. Ask in a plain message, do the work and say how it ended.
fn without_window(job: &Job, why: &str) -> i32 {
    let dir = job.dir.lock().unwrap().clone();
    let question = match (&job.index, job.update) {
        (None, _) => "Видалити Скайнет? Пам'ять і ключі залишаться.".to_string(),
        (_, true) => format!("Оновити Скайнет?\n\n{}", dir.display()),
        _ => format!("Встановити Скайнет?\n\n{}", dir.display()),
    };
    if !win::ask(&question) { return 0; }
    if job.index.is_none() {
        let r = uninstall(&dir, true, true);
        win::tell(r.as_ref().map(|_| "Скайнет видалено. Пам'ять і ключі лишилися.").unwrap_or_else(|e| e), r.is_err());
        return r.is_err() as i32;
    }
    job.stage.store(UNPACK, SeqCst);
    match install(job, &dir, |_| ()) {
        Ok(()) => win::tell("Скайнет встановлено, але щоб відкрити вікно, йому потрібен Microsoft Edge WebView2. Постав його з сайту Microsoft і запусти Скайнет з робочого стола.", false),
        Err(e) => {
            win::tell(&format!("{e}\n\n{why}"), true);
            return 1;
        }
    }
    0
}

fn install(job: &Job, dir: &Path, say: impl Fn(f64) + Sync) -> Result<(), String> {
    let index = job.index.as_ref().ok_or("")?;
    work::check_folder(dir)?;
    let progress = &job.progress;
    let done = AtomicBool::new(false);
    let unpacked = thread::scope(|s| {
        s.spawn(|| {
            while !done.load(SeqCst) {
                say(0.92 * (progress.done.load(SeqCst) as f64 / index.size.max(1) as f64).min(1.0));
                thread::sleep(Duration::from_millis(80));
            }
        });
        let r = work::unpack(&job.setup, index, dir, progress);
        done.store(true, SeqCst);
        r
    });
    let result = unpacked.map_err(|e| e.to_string()).and_then(|_| {
        // from here on there is no way back, so the last word about cancelling is said here
        if job.stage.compare_exchange(UNPACK, SWAP, SeqCst, SeqCst).is_err() {
            let _ = work::remove(&dir.join(".new"));
            return Err("Скасовано".into());
        }
        say(0.93);
        win::close_app(dir);
        // another folder was chosen for an installed Skynet: it moves there
        let from = job.old.as_deref().filter(|old| work::place_of(old, dir) == work::Place::Apart);
        if let Some(old) = from {
            win::close_app(old);
        }
        say(0.95);
        work::place(dir).map_err(|e| format!("Не вдалося замінити файли: {e}"))?;
        say(0.98);
        if let Some(old) = from {
            work::carry(old, dir).map_err(|e| format!("Не вдалося перенести ключі: {e}"))?;
        }
        keep_old_keys(dir);
        let me = env::current_exe().map_err(|e| e.to_string())?;
        fs::copy(me, dir.join("Uninstall.exe")).map_err(|e| e.to_string())?;
        win::register(dir, &index.version, index.size, &job.lang.lock().unwrap()).map_err(|e| e.to_string())?;
        // a missing shortcut is no reason to call the installation failed
        if !job.update || from.is_some() {
            let _ = win::start_menu(dir);
        }
        if !job.update || (from.is_some() && win::has_desktop_link()) {
            let _ = win::desktop(Some(dir));
        }
        if let Some(old) = from {
            if win::autostart() {
                let _ = win::set_autostart(Some(dir));
            }
            // last: everything already points to the new folder; a file left behind is no failure
            let _ = work::uninstall(old, false);
        }
        Ok(())
    });
    if result.is_err() {
        let _ = fs::remove_dir(dir); // only when empty: we made it
    }
    let _ = job.stage.try_update(SeqCst, SeqCst, |s| (s != CANCEL).then_some(IDLE));
    result
}

/// Whoever ran Skynet from the repository does not type the keys again.
fn keep_old_keys(dir: &Path) {
    let to = dir.join("core").join(".env");
    if let (false, Ok(old)) = (to.exists(), fs::read_to_string(win::local().join(r"Skynet\core-dir.txt"))) {
        let _ = fs::copy(Path::new(old.trim()).join(".env"), to);
    }
}

fn uninstall(dir: &Path, memory: bool, keys: bool) -> Result<(), String> {
    win::close_app(dir);
    work::uninstall(dir, keys).map_err(|e| format!("Не вдалося видалити файли: {e}"))?;
    win::unregister();
    if !memory {
        // to the recycle bin, not for good: the person may change their mind
        if !win::to_bin(&win::data_folders()) {
            return Err("Програму видалено, але пам'ять не вдалося перенести в кошик".into());
        }
    }
    Ok(())
}

/// The choices made in the installer, for the first start of the app (skynet_core/firstrun.py).
fn leave_choices(choices: Value) {
    let dir = win::local().join("Skynet");
    let _ = fs::create_dir_all(&dir);
    let _ = fs::write(dir.join("first.json"), choices.to_string());
}

fn no_space(job: &Job, dir: &Path) -> Option<Value> {
    let need = job.index.as_ref()?.size + (100 << 20);
    let free = win::free(dir)?;
    if free >= need { return None; }
    let disks: Vec<_> = win::disks().into_iter().map(|(l, free, all)| json!({"l": l.to_string(), "free": free, "all": all, "ok": free >= need})).collect();
    let now = dir.to_string_lossy().chars().next().unwrap_or('C').to_ascii_uppercase().to_string();
    Some(json!({"space": {"need": need, "now": now, "disks": disks}}))
}

fn window(job: Arc<Job>) -> Result<i32, String> {
    let mut events = EventLoopBuilder::<Do>::with_user_event().build();
    let proxy = events.create_proxy();
    let monitor = events.primary_monitor();
    let (mut w, mut h) = (1080.0, 660.0);
    if let Some(m) = &monitor {
        let s = m.size().to_logical::<f64>(m.scale_factor());
        let k = ((s.width - 40.0) / w).min((s.height - 90.0) / h).clamp(0.4, 1.25);
        (w, h) = (w * k, h * k);
    }
    let win_ = WindowBuilder::new()
        .with_title(if job.index.is_some() { "Встановлення Скайнета" } else { "Видалення Скайнета" })
        .with_inner_size(LogicalSize::new(w, h))
        .with_resizable(false)
        .with_decorations(false)
        .with_transparent(true)
        .with_undecorated_shadow(false)
        .with_visible(false)
        .with_window_icon(Icon::from_resource(1, None).ok())
        .build(&events)
        .map_err(|e| e.to_string())?;
    if let Some(m) = monitor {
        let (all, own, at) = (m.size(), win_.outer_size(), m.position());
        win_.set_outer_position(PhysicalPosition::new(at.x + (all.width as i32 - own.width as i32) / 2, at.y + (all.height as i32 - own.height as i32) / 2));
    }

    let near = env::current_exe().ok().and_then(|p| p.parent().map(|d| d.join("web")));
    let mut context = WebContext::new(near);
    let start = json!({
        "bye": job.index.is_none(), "update": job.update, "go": job.update && env::args().any(|a| a.eq_ignore_ascii_case("/u")), "version": job.index.as_ref().map(|i| i.version.clone()),
        "dir": shown(&job.dir.lock().unwrap()), "lang": job.lang.lock().unwrap().clone(), "autostart": !job.update || win::autostart(), "shortcut": !job.update || win::has_desktop_link(),
    });
    let ask = proxy.clone();
    let view = WebViewBuilder::new_with_web_context(&mut context)
        .with_transparent(true)
        .with_devtools(false)
        .with_browser_accelerator_keys(false)
        .with_initialization_script(format!("window.START={start}"))
        .with_custom_protocol("skynet".into(), |_, r| page(r.uri().path()))
        .with_navigation_handler(|url| url.starts_with(HOME))
        .with_new_window_req_handler(|_, _| wry::NewWindowResponse::Deny)
        .with_ipc_handler(move |r| {
            if let Ok(a) = serde_json::from_str::<Ask>(r.body()) {
                let _ = ask.send_event(Do::Ask(a));
            }
        })
        .with_url("skynet://localhost/")
        .build(&win_)
        .map_err(|e| e.to_string())?;

    // if the page stays silent, show the window anyway: better a bare one than none
    let late = proxy.clone();
    thread::spawn(move || {
        thread::sleep(Duration::from_secs(5));
        let _ = late.send_event(Do::Show);
    });

    use tao::platform::run_return::EventLoopExtRunReturn;
    let (mut ready, mut shown_once) = (false, false);
    let code = events.run_return(|event, _, flow| {
        *flow = ControlFlow::Wait;
        let say = |v: Value| { let _ = view.evaluate_script(&format!("on({v})")); };
        let mut quit = false;
        match event {
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => {
                if ready { say(json!({"close": true})) } else { quit = true }
            }
            Event::UserEvent(Do::Show) if !shown_once => {
                shown_once = true;
                win_.set_visible(true);
                win_.set_focus();
            }
            Event::UserEvent(Do::Js(v)) => say(v),
            Event::UserEvent(Do::Quit) => quit = true,
            Event::UserEvent(Do::Ask(a)) => match a {
                Ask::Ready => {
                    ready = true;
                    let _ = proxy.send_event(Do::Show);
                }
                Ask::Drag => { let _ = win_.drag_window(); }
                Ask::Min => win_.set_minimized(true),
                Ask::Close => match job.stage.load(SeqCst) {
                    SWAP => {} // a second or two; half-replaced files would be worse
                    _ => {
                        if job.stage.compare_exchange(UNPACK, CANCEL, SeqCst, SeqCst).is_ok() {
                            job.progress.cancel.store(true, SeqCst); // the worker cleans up and then quits
                            win_.set_visible(false);
                        } else {
                            quit = true;
                        }
                    }
                },
                Ask::Pick => {
                    let from = job.dir.lock().unwrap().clone();
                    let from = from.ancestors().find(|p| p.exists()).map(Path::to_path_buf).unwrap_or_default();
                    if let Some(d) = rfd::FileDialog::new().set_parent(&win_).set_directory(from).set_title("Куди поставити Скайнет?").pick_folder() {
                        let d = work::own_folder(&d);
                        let inside = job.old.as_deref().is_some_and(|old| work::place_of(old, &d) == work::Place::Inside);
                        match if inside { Err("Обери іншу теку".into()) } else { work::check_folder(&d) } {
                            Ok(()) => {
                                let _ = fs::remove_dir(&d); // checked; made again when it is time
                                say(json!({"dir": shown(&d)}));
                                *job.dir.lock().unwrap() = d;
                            }
                            Err(e) => say(json!({"note": e})),
                        }
                    }
                }
                Ask::Install { disk, lang } => {
                    if job.index.is_some() && job.stage.load(SeqCst) == IDLE {
                        if let Some(l) = lang { *job.lang.lock().unwrap() = l; }
                        if let Some(l) = disk.filter(|l| l.is_ascii_alphabetic()) {
                            *job.dir.lock().unwrap() = work::own_folder(Path::new(&format!("{l}:\\")));
                        }
                        let dir = job.dir.lock().unwrap().clone();
                        match no_space(&job, &dir) {
                            Some(v) => say(v),
                            None => {
                                job.progress.cancel.store(false, SeqCst); // after a failed try
                                job.progress.done.store(0, SeqCst);
                                job.stage.store(UNPACK, SeqCst); // now, not in the thread: a double click must not start two
                                say(json!({"go": true}));
                                let (job, proxy) = (job.clone(), proxy.clone());
                                thread::spawn(move || {
                                    // an update is a restart: the old app goes away now, not when the files are already unpacked
                                    let had = job.old.clone().unwrap_or_else(|| dir.clone());
                                    if job.update { win::close_app(&had); }
                                    let r = install(&job, &dir, |p| send(&proxy, json!({"p": p})));
                                    if r.is_err() && job.update && had.join("Skynet.exe").exists() {
                                        let _ = win::open_app(&had); // not updated: the old one comes back
                                    }
                                    match r {
                                        _ if job.stage.load(SeqCst) == CANCEL => { let _ = proxy.send_event(Do::Quit); }
                                        Ok(()) => send(&proxy, json!({"done": true})),
                                        Err(e) => send(&proxy, json!({"error": e})),
                                    }
                                });
                            }
                        }
                    }
                }
                Ask::Apply { autostart, shortcut, pet, sky, lang, account, open } => {
                    let dir = job.dir.lock().unwrap().clone();
                    let _ = win::set_autostart(autostart.then_some(dir.as_path()));
                    if shortcut != win::has_desktop_link() { let _ = win::desktop(shortcut.then_some(dir.as_path())); }
                    if !job.update {
                        leave_choices(json!({"scene": sky, "pet": pet, "lang": lang, "account": account}));
                    } else if lang.is_some() {
                        leave_choices(json!({"lang": lang}));
                    }
                    if open { let _ = win::open_app(&dir); }
                    quit = true;
                }
                Ask::Remove { memory, keys } => {
                    if job.index.is_none() && job.stage.swap(SWAP, SeqCst) == IDLE {
                        let (job, proxy) = (job.clone(), proxy.clone());
                        thread::spawn(move || {
                            let dir = job.dir.lock().unwrap().clone();
                            let r = uninstall(&dir, memory, keys);
                            job.stage.store(IDLE, SeqCst);
                            send(&proxy, match r { Ok(()) => json!({"gone": true}), Err(e) => json!({"error": e}) });
                        });
                    }
                }
            },
            _ => {}
        }
        if quit { *flow = ControlFlow::Exit; }
    });
    Ok(code)
}

fn send(p: &EventLoopProxy<Do>, v: Value) {
    let _ = p.send_event(Do::Js(v));
}

/// The folder as the page shows it.
fn shown(dir: &Path) -> String {
    if dir == win::default_folder() { "Програми / Skynet".into() } else { dir.display().to_string() }
}

fn page(path: &str) -> http::Response<Cow<'static, [u8]>> {
    let name = match path.trim_start_matches('/') { "" => "index.html", n => n };
    let body = UI.get_file(name).map(|f| f.contents()).or_else(|| FONTS.iter().find(|f| f.0 == name).map(|f| f.1));
    let kind = match name.rsplit('.').next() {
        Some("html") => "text/html; charset=utf-8",
        Some("js") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("webp") => "image/webp",
        Some("png") => "image/png",
        Some("woff2") => "font/woff2",
        _ => "application/octet-stream",
    };
    http::Response::builder().status(if body.is_some() { 200 } else { 404 }).header("Content-Type", kind).header("Access-Control-Allow-Origin", "*").body(Cow::Borrowed(body.unwrap_or_default())).unwrap()
}
