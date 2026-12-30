//! Skynet-Setup.exe itself. The window of the installer needs WebView2Loader.dll beside it, and a program cannot start
//! without its dll, so this small one, which needs nothing, takes both out of its own end into a temporary folder,
//! runs the window with everything it was called with, waits for it and cleans up.
//! How the end of the file is built: window/src/work.rs.
#![cfg_attr(windows, windows_subsystem = "windows")]

use std::{
    env,
    error::Error,
    fs::{self, File},
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    process::Command,
    thread::sleep,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

#[derive(serde::Deserialize)]
struct Part {
    name: String,
    at: u64,
    len: u64,
}
#[derive(serde::Deserialize)]
struct Index {
    files: Vec<Part>,
}

fn unpack(me: &Path, to: &Path) -> Result<(), Box<dyn Error>> {
    let mut f = File::open(me)?;
    let end = f.metadata()?.len();
    let mut tail = [0u8; 16];
    f.seek(SeekFrom::Start(end - 16))?;
    f.read_exact(&mut tail)?;
    let len = u64::from_le_bytes(tail[..8].try_into()?);
    if &tail[8..] != b"SKYNET01" || len > 1 << 20 {
        return Err("Файл завантажився не повністю. Завантаж його ще раз.".into());
    }
    f.seek(SeekFrom::Start(end - 16 - len))?;
    let mut text = vec![0; len as usize];
    f.read_exact(&mut text)?;
    for p in serde_json::from_slice::<Index>(&text)?.files {
        let mut data = vec![0; p.len as usize];
        f.seek(SeekFrom::Start(p.at))?;
        f.read_exact(&mut data)?;
        fs::write(to.join(Path::new(&p.name).file_name().ok_or("name")?), data)?;
    }
    Ok(())
}

fn run(temp: &PathBuf) -> Result<i32, Box<dyn Error>> {
    let me = env::current_exe()?;
    fs::create_dir_all(temp)?;
    unpack(&me, temp)?;
    let status = Command::new(temp.join("window.exe")).arg("--setup").arg(&me).args(env::args_os().skip(1)).current_dir(temp).status()?;
    Ok(status.code().unwrap_or(1))
}

fn main() {
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let temp = env::temp_dir().join(format!("skynet-setup-{}-{stamp:x}", std::process::id()));
    let code = run(&temp).unwrap_or_else(|e| {
        tell(&e.to_string());
        1
    });
    for _ in 0..20 {
        if fs::remove_dir_all(&temp).is_ok() || !temp.exists() {
            break; // the browser part of the window closes a moment later than the window
        }
        sleep(Duration::from_millis(250));
    }
    std::process::exit(code);
}

#[cfg(windows)]
fn tell(text: &str) {
    use windows::{core::HSTRING, Win32::UI::WindowsAndMessaging::*};
    if !env::args().any(|a| a.eq_ignore_ascii_case("/s")) {
        unsafe { MessageBoxW(None, &HSTRING::from(text), &HSTRING::from("Скайнет"), MB_OK | MB_ICONERROR) };
    }
}
#[cfg(not(windows))]
fn tell(text: &str) {
    eprintln!("{text}");
}
