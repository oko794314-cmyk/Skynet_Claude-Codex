//! Windows itself: known folders, shortcuts, the registry, disks, running programs.

use std::{env, ffi::OsString, io, os::windows::ffi::{OsStrExt, OsStringExt}, os::windows::process::CommandExt, path::{Path, PathBuf}, process::Command, thread::sleep, time::Duration};

use windows::{
    core::{w, Interface, HSTRING, PCWSTR, PWSTR},
    Win32::{
        Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS},
        Storage::FileSystem::{GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives},
        System::{
            Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, IPersistFile, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED},
            Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS},
            Threading::{CreateMutexW, OpenProcess, QueryFullProcessImageNameW, TerminateProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE},
        },
        UI::{Shell::{FOLDERID_Desktop, FOLDERID_LocalAppData, FOLDERID_Profile, FOLDERID_Programs, IShellLinkW, SHFileOperationW, SHFILEOPSTRUCTW, SHGetKnownFolderPath, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, FOF_WANTNUKEWARNING, FO_DELETE, ShellLink, KF_FLAG_DEFAULT}, WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, IDYES, MB_ICONINFORMATION, MB_ICONQUESTION, MB_OK, MB_YESNO}},
    },
};
use winreg::{enums::HKEY_CURRENT_USER, RegKey};

const UNINSTALL: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Skynet";
const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const LINK: &str = "Скайнет.lnk";
const NO_WINDOW: u32 = 0x0800_0000;
const DETACHED: u32 = 0x0000_0008 | 0x0000_0200;

fn known(id: *const windows::core::GUID, fallback: &str) -> PathBuf {
    unsafe {
        if let Ok(p) = SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None) {
            let path = PathBuf::from(OsString::from_wide(p.as_wide()));
            CoTaskMemFree(Some(p.0 as _));
            return path;
        }
    }
    PathBuf::from(env::var_os("USERPROFILE").unwrap_or_default()).join(fallback)
}
pub fn local() -> PathBuf { known(&FOLDERID_LocalAppData, r"AppData\Local") }
fn desktop_link() -> PathBuf { known(&FOLDERID_Desktop, "Desktop").join(LINK) }
fn start_link() -> PathBuf { known(&FOLDERID_Programs, r"AppData\Roaming\Microsoft\Windows\Start Menu\Programs").join(LINK) }

/// Where Skynet is installed now, if it is.
pub fn installed() -> Option<PathBuf> {
    let old = local().join(r"Programs\Skynet"); // the first installer had no choice of a folder and wrote none down
    let written = RegKey::predef(HKEY_CURRENT_USER).open_subkey(UNINSTALL).and_then(|k| k.get_value::<String, _>("InstallLocation")).ok().map(PathBuf::from);
    [written, Some(old)].into_iter().flatten().find(|d| d.join("Skynet.exe").exists() && d.join("core").is_dir())
}
pub fn default_folder() -> PathBuf { local().join(r"Programs\Skynet") }

/// The language picked the last time.
pub fn language() -> Option<String> {
    RegKey::predef(HKEY_CURRENT_USER).open_subkey(UNINSTALL).and_then(|k| k.get_value("Language")).ok()
}

pub fn register(dir: &Path, version: &str, size: u64, lang: &str) -> io::Result<()> {
    let (k, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(UNINSTALL)?;
    let text = |p: PathBuf| p.display().to_string();
    k.set_value("DisplayName", &"Скайнет")?;
    k.set_value("DisplayIcon", &text(dir.join("Skynet.ico")))?;
    k.set_value("Publisher", &"DevOops")?;
    k.set_value("DisplayVersion", &version)?;
    if !lang.is_empty() {
        k.set_value("Language", &lang)?;
    }
    k.set_value("InstallLocation", &text(dir.into()))?;
    k.set_value("EstimatedSize", &((size / 1024) as u32))?;
    k.set_value("NoModify", &1u32)?;
    k.set_value("NoRepair", &1u32)?;
    k.set_value("UninstallString", &format!("\"{}\"", text(dir.join("Uninstall.exe"))))?;
    k.set_value("QuietUninstallString", &format!("\"{}\" /S", text(dir.join("Uninstall.exe"))))
}

pub fn unregister() {
    let root = RegKey::predef(HKEY_CURRENT_USER);
    let _ = root.delete_subkey_all(UNINSTALL);
    let _ = std::fs::remove_file(desktop_link());
    let _ = std::fs::remove_file(start_link());
    let _ = set_autostart(None);
}

pub fn autostart() -> bool {
    RegKey::predef(HKEY_CURRENT_USER).open_subkey(RUN).and_then(|k| k.get_value::<String, _>("Skynet")).is_ok()
}
pub fn set_autostart(dir: Option<&Path>) -> io::Result<()> {
    let (k, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(RUN)?;
    match dir {
        Some(d) => k.set_value("Skynet", &format!("\"{}\"", d.join("Skynet.exe").display())),
        None => k.delete_value("Skynet").or_else(|e| if e.kind() == io::ErrorKind::NotFound { Ok(()) } else { Err(e) }),
    }
}

fn link(at: &Path, dir: &Path) -> windows::core::Result<()> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let l: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
        l.SetPath(&HSTRING::from(dir.join("Skynet.exe").as_path()))?;
        l.SetWorkingDirectory(&HSTRING::from(dir))?;
        l.SetIconLocation(&HSTRING::from(dir.join("Skynet.ico").as_path()), 0)?;
        l.cast::<IPersistFile>()?.Save(&HSTRING::from(at), true)
    }
}
pub fn start_menu(dir: &Path) -> io::Result<()> { link(&start_link(), dir).map_err(io::Error::from) }
pub fn has_desktop_link() -> bool { desktop_link().exists() }
pub fn desktop(dir: Option<&Path>) -> io::Result<()> {
    match dir {
        Some(d) => link(&desktop_link(), d).map_err(io::Error::from),
        None => work::remove(&desktop_link()),
    }
}

/// Free bytes for this person on the disk of `path`.
pub fn free(path: &Path) -> Option<u64> {
    let there = path.ancestors().find(|p| p.exists())?;
    let mut n = 0u64;
    unsafe { GetDiskFreeSpaceExW(&HSTRING::from(there), Some(&mut n), None, None).ok()? };
    Some(n)
}
/// Built-in disks: letter, free, all.
pub fn disks() -> Vec<(char, u64, u64)> {
    let mask = unsafe { GetLogicalDrives() };
    (0..26u8)
        .filter(|i| mask & (1 << i) != 0)
        .filter_map(|i| {
            let letter = (b'A' + i) as char;
            let root = HSTRING::from(format!("{letter}:\\"));
            let (mut free, mut all) = (0u64, 0u64);
            unsafe {
                if GetDriveTypeW(&root) != 3 { return None; } // DRIVE_FIXED
                GetDiskFreeSpaceExW(&root, Some(&mut free), Some(&mut all), None).ok()?;
            }
            Some((letter, free, all))
        })
        .collect()
}

/// Programs started from `dir`, except ourselves: (id, name in small letters).
fn running(dir: &Path) -> Vec<(u32, String)> {
    let home = format!("{}\\", dir.display()).to_lowercase();
    let mut list = vec![];
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return list };
        let mut e = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut more = Process32FirstW(snap, &mut e).is_ok();
        while more {
            if e.th32ProcessID != std::process::id() {
                if let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, e.th32ProcessID) {
                    let (mut buf, mut n) = ([0u16; 1024], 1024u32);
                    if QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut n).is_ok() {
                        let path = String::from_utf16_lossy(&buf[..n as usize]).to_lowercase();
                        if let Some(name) = path.strip_prefix(&home) {
                            list.push((e.th32ProcessID, name.into()));
                        }
                    }
                    let _ = CloseHandle(h);
                }
            }
            more = Process32NextW(snap, &mut e).is_ok();
        }
        let _ = CloseHandle(snap);
    }
    list
}
fn stop(id: u32) {
    unsafe {
        if let Ok(h) = OpenProcess(PROCESS_TERMINATE, false, id) {
            let _ = TerminateProcess(h, 0);
            let _ = CloseHandle(h);
        }
    }
}
/// Closes the installed Skynet: first the window; the core sees that and finishes its work by itself, up to three seconds.
pub fn close_app(dir: &Path) {
    running(dir).iter().filter(|p| p.1 == "skynet.exe").for_each(|p| stop(p.0));
    for _ in 0..12 {
        if running(dir).is_empty() { return; }
        sleep(Duration::from_millis(250));
    }
    running(dir).iter().for_each(|p| stop(p.0));
    sleep(Duration::from_millis(400));
}

pub fn open_app(dir: &Path) -> io::Result<()> {
    Command::new(dir.join("Skynet.exe")).current_dir(dir).creation_flags(DETACHED).spawn().map(|_| ())
}

/// Removes a folder after this program ends (a running program cannot delete itself).
pub fn remove_later(dir: &Path) {
    let _ = Command::new("cmd").raw_arg(format!("/d /c ping -n 4 127.0.0.1 >nul & rmdir /s /q \"{}\"", dir.display())).current_dir(env::temp_dir()).creation_flags(NO_WINDOW).spawn();
}

/// Only one installer at a time.
pub fn alone() -> bool {
    unsafe {
        let m = CreateMutexW(None, false, w!("Local\\SkynetInstaller"));
        m.is_ok() && GetLastError() != ERROR_ALREADY_EXISTS
    }
}

pub fn tell(text: &str, bad: bool) {
    unsafe { MessageBoxW(None, &HSTRING::from(text), w!("Скайнет"), MB_OK | if bad { MB_ICONERROR } else { MB_ICONINFORMATION }) };
}

pub fn ask(text: &str) -> bool {
    unsafe { MessageBoxW(None, &HSTRING::from(text), w!("Скайнет"), MB_YESNO | MB_ICONQUESTION) == IDYES }
}

/// The person's own folder of Skynet, the same rules as skynet_core/datadir.py: only a folder that has our files in it.
pub fn data_folders() -> Vec<PathBuf> {
    let home = known(&FOLDERID_Profile, "");
    let ours = |d: &PathBuf| ["skynet.db", "settings.json", "account.session", "accounts", "ui-state", "usage.json", "access.json"].iter().any(|m| d.join(m).exists());
    let mut list: Vec<_> = ["Skynet", "SkynetData", ".skynet"].iter().map(|n| home.join(n)).filter(ours).collect();
    list.push(local().join("ua.skynet.desktop")); // the window's own storage
    list.retain(|d| d.is_dir());
    list
}


/// Moves folders to the recycle bin. When one does not fit there, Windows itself asks before deleting it for good.
pub fn to_bin(dirs: &[PathBuf]) -> bool {
    if dirs.is_empty() { return true; }
    let mut list: Vec<u16> = dirs.iter().flat_map(|d| d.as_os_str().encode_wide().chain([0])).collect();
    list.push(0);
    let flags = FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT | FOF_WANTNUKEWARNING;
    let mut op = SHFILEOPSTRUCTW { wFunc: FO_DELETE, pFrom: PCWSTR(list.as_ptr()), fFlags: flags.0 as u16, ..Default::default() };
    unsafe { SHFileOperationW(&mut op) == 0 && !op.fAnyOperationsAborted.as_bool() }
}
