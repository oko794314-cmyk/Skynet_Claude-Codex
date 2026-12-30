//! What the installer does with files. Knows nothing about windows or the registry, so it is tested on any system.
//!
//! Skynet-Setup.exe is a small program with everything else glued to its end:
//!   the program | window.exe | WebView2Loader.dll | pack 0 | pack 1 … | index (json) | length of the index, u64 LE | MARK
//! A pack is a .tar.xz; the packs are independent, so several are unpacked at once.

use std::{
    fs::{self, File},
    io::{self, Read, Seek, SeekFrom},
    path::{Component, Path, PathBuf},
    sync::atomic::{AtomicBool, AtomicU64, Ordering},
    thread,
    time::Duration,
};

use serde::Deserialize;

pub const MARK: &[u8; 8] = b"SKYNET01";
/// Replaced whole on an update, so that files removed from the program do not stay behind.
/// Everything else in `core` is laid over what is there: the person's keys (`core/.env`) and own plugins live there.
const WHOLE: [&str; 4] = ["python", "core/skynet", "core/skynet_core", "core/desktop"];
/// Everything the installer has ever put into its folder. Nothing outside this list is deleted.
const OURS: [&str; 12] = [
    "python", "core/skynet", "core/skynet_core", "core/desktop", "core/extension", "core/plugins",
    "core/.env.example", "Skynet.exe", "WebView2Loader.dll", "Skynet.ico", "Uninstall.exe", ".new",
];

#[derive(Deserialize, Clone)]
pub struct Part {
    pub name: String,
    pub at: u64,
    pub len: u64,
}

#[derive(Deserialize, Clone)]
pub struct Index {
    pub version: String,
    /// Bytes on the disk after unpacking.
    pub size: u64,
    pub packs: Vec<Part>,
}

pub fn index(setup: &Path) -> io::Result<Index> {
    let broken = || io::Error::new(io::ErrorKind::InvalidData, "Файл встановлювача пошкоджений. Завантаж його ще раз");
    let mut f = File::open(setup)?;
    let end = f.metadata()?.len();
    let mut tail = [0u8; 16];
    f.seek(SeekFrom::Start(end.checked_sub(16).ok_or_else(broken)?))?;
    f.read_exact(&mut tail)?;
    let len = u64::from_le_bytes(tail[..8].try_into().unwrap());
    if &tail[8..] != MARK || len > 1 << 20 || len + 16 > end {
        return Err(broken());
    }
    f.seek(SeekFrom::Start(end - 16 - len))?;
    let mut text = vec![0; len as usize];
    f.read_exact(&mut text)?;
    serde_json::from_slice(&text).map_err(|_| broken())
}

#[derive(Default)]
pub struct Progress {
    pub done: AtomicU64,
    pub cancel: AtomicBool,
}

struct Counted<'a, R> {
    inner: R,
    p: &'a Progress,
}

impl<R: Read> Read for Counted<'_, R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.p.cancel.load(Ordering::Relaxed) {
            return Err(io::Error::new(io::ErrorKind::Other, "Скасовано"));
        }
        let n = self.inner.read(buf)?;
        self.p.done.fetch_add(n as u64, Ordering::Relaxed);
        Ok(n)
    }
}

/// Unpacks everything into `dir/.new`. What is installed keeps working meanwhile; a failure leaves it untouched.
pub fn unpack(setup: &Path, index: &Index, dir: &Path, p: &Progress) -> io::Result<()> {
    let new = dir.join(".new");
    remove(&new)?;
    fs::create_dir_all(&new)?;
    let result = thread::scope(|s| {
        let jobs: Vec<_> = index
            .packs
            .iter()
            .map(|part| {
                let new = &new;
                s.spawn(move || -> io::Result<()> {
                    let mut f = File::open(setup)?;
                    f.seek(SeekFrom::Start(part.at))?;
                    let xz = liblzma::read::XzDecoder::new(io::BufReader::with_capacity(1 << 20, f.take(part.len)));
                    let mut tar = tar::Archive::new(io::BufReader::with_capacity(1 << 20, Counted { inner: xz, p }));
                    tar.set_preserve_mtime(false);
                    tar.unpack(new)?;
                    // to the very end: only there xz compares the checksum
                    io::copy(&mut tar.into_inner(), &mut io::sink()).map(|_| ())
                })
            })
            .collect();
        let mut first = Ok(());
        for j in jobs {
            let r = j.join().unwrap_or_else(|_| Err(io::Error::new(io::ErrorKind::Other, "Збій розпакування")));
            if r.is_err() && first.is_ok() {
                p.cancel.store(true, Ordering::Relaxed); // the others need not finish
                first = r;
            }
        }
        first
    });
    if result.is_err() {
        let _ = remove(&new);
    }
    result
}

/// Puts the unpacked files in place. The program must be closed by now.
pub fn place(dir: &Path) -> io::Result<()> {
    let new = dir.join(".new");
    lay(&new, dir, "")?;
    remove(&new)
}

fn lay(from: &Path, to: &Path, at: &str) -> io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let name = entry.file_name();
        let rel = if at.is_empty() { name.to_string_lossy().into_owned() } else { format!("{at}/{}", name.to_string_lossy()) };
        let (src, dst) = (entry.path(), to.join(&name));
        if entry.file_type()?.is_dir() && !WHOLE.contains(&rel.as_str()) {
            lay(&src, &dst, &rel)?;
        } else {
            patiently(|| {
                remove(&dst)?;
                fs::rename(&src, &dst)
            })?;
        }
    }
    Ok(())
}

/// A file or a folder with everything in it; no such thing is fine. Links are removed, never followed.
pub fn remove(path: &Path) -> io::Result<()> {
    let r = match fs::symlink_metadata(path) {
        Err(_) => return Ok(()),
        Ok(m) if m.is_dir() => fs::remove_dir_all(path),
        Ok(_) => fs::remove_file(path),
    };
    match r {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        r => r,
    }
}

/// An antivirus or a closing program holds a file for a moment: try for about eight seconds.
fn patiently(mut f: impl FnMut() -> io::Result<()>) -> io::Result<()> {
    let mut last = Ok(());
    for _ in 0..32 {
        last = f();
        if last.is_ok() {
            break;
        }
        thread::sleep(Duration::from_millis(250));
    }
    last
}

/// Removes the program and leaves everything it did not put there.
pub fn uninstall(dir: &Path, keep_keys: bool) -> io::Result<()> {
    for name in OURS {
        let path = dir.join(name);
        patiently(|| remove(&path))?;
    }
    let core = dir.join("core");
    if let Ok(list) = fs::read_dir(&core) {
        for f in list.flatten() {
            let ext = f.path().extension().map(|e| e.to_ascii_lowercase());
            if f.path().is_file() && ext.is_some_and(|e| e == "json" || e == "toml" || e == "md") {
                remove(&f.path())?;
            }
        }
    }
    if !keep_keys {
        remove(&core.join(".env"))?;
    }
    let _ = fs::remove_dir(&core); // only when empty
    let _ = fs::remove_dir(dir);
    Ok(())
}

/// The folder the person picked, made ours: always a folder of its own, so nothing of theirs is mixed in.
pub fn own_folder(picked: &Path) -> PathBuf {
    let named = picked.file_name().is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case("skynet"));
    if named && (picked.join("Skynet.exe").exists() || is_empty(picked)) { picked.into() } else { picked.join("Skynet") }
}

fn is_empty(dir: &Path) -> bool {
    fs::read_dir(dir).map(|mut d| d.next().is_none()).unwrap_or(true)
}

/// The person's files that live inside the program's folder.
const THEIRS: [&str; 2] = ["core/.env", "core/mcp_servers.json"];

/// Takes them along when the program moves to another folder. What is already there is not overwritten.
pub fn carry(old: &Path, new: &Path) -> io::Result<()> {
    for name in THEIRS {
        let (from, to) = (old.join(name), new.join(name));
        if from.is_file() && !to.exists() {
            fs::create_dir_all(new.join("core"))?;
            fs::copy(from, to)?;
        }
    }
    Ok(())
}

/// Where one folder is to the other. Windows does not tell small and capital letters apart, and one folder may have
/// several spellings, so both are resolved first: removing the «old» one must never remove the new one.
#[derive(Debug, PartialEq)]
pub enum Place {
    Same,
    Inside,
    Apart,
}

pub fn place_of(a: &Path, b: &Path) -> Place {
    // a folder that does not exist yet: resolve the part that does
    let real = |p: &Path| -> Vec<String> {
        let found = p.ancestors().find_map(|up| fs::canonicalize(up).ok().map(|c| (c, up)));
        let full = match found {
            Some((c, up)) => c.join(p.strip_prefix(up).unwrap_or(Path::new(""))),
            None => p.to_path_buf(),
        };
        full.components().map(|c| c.as_os_str().to_string_lossy().to_lowercase()).filter(|c| !c.is_empty()).collect()
    };
    let (a, b) = (real(a), real(b));
    if a == b {
        Place::Same
    } else if a.starts_with(&b) || b.starts_with(&a) {
        Place::Inside
    } else {
        Place::Apart
    }
}

/// May we install here? A full folder that is not our program is refused.
pub fn check_folder(dir: &Path) -> Result<(), String> {
    if !dir.is_absolute() || dir.components().any(|c| c == Component::ParentDir) {
        return Err("Обери іншу теку".into());
    }
    if !is_empty(dir) && !dir.join("Skynet.exe").exists() && !dir.join("core").exists() && !dir.join(".new").exists() {
        return Err("У цій теці вже є чужі файли".into());
    }
    fs::create_dir_all(dir).map_err(|_| "Сюди не можна записувати".to_string())?;
    let probe = dir.join(".probe");
    fs::write(&probe, b"").map_err(|_| "Сюди не можна записувати".to_string())?;
    let _ = fs::remove_file(probe);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("skynet-installer-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }
    fn put(root: &Path, name: &str, text: &str) {
        let p = root.join(name);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, text).unwrap();
    }
    fn pack(files: &[(&str, &str)]) -> Vec<u8> {
        let mut t = tar::Builder::new(liblzma::write::XzEncoder::new(Vec::new(), 1));
        for (name, text) in files {
            let mut h = tar::Header::new_gnu();
            h.set_size(text.len() as u64);
            h.set_mode(0o644);
            t.append_data(&mut h, name, text.as_bytes()).unwrap();
        }
        t.into_inner().unwrap().finish().unwrap()
    }
    fn setup(dir: &Path, packs: &[Vec<u8>]) -> PathBuf {
        let path = dir.join("setup.exe");
        let mut f = File::create(&path).unwrap();
        f.write_all(b"MZ program").unwrap();
        let (mut at, mut list) = (10u64, vec![]);
        for (i, p) in packs.iter().enumerate() {
            f.write_all(p).unwrap();
            list.push(format!(r#"{{"name":"pack{i}","at":{at},"len":{}}}"#, p.len()));
            at += p.len() as u64;
        }
        let json = format!(r#"{{"version":"1.2.3","size":100,"packs":[{}]}}"#, list.join(","));
        f.write_all(json.as_bytes()).unwrap();
        f.write_all(&(json.len() as u64).to_le_bytes()).unwrap();
        f.write_all(MARK).unwrap();
        path
    }

    #[test]
    fn installs_and_updates_keeping_what_is_the_persons() {
        let d = temp("update");
        let s = setup(&d, &[pack(&[("Skynet.exe", "new"), ("core/skynet/a.py", "new")]), pack(&[("python/python.exe", "new"), ("core/plugins/ours.json", "new")])]);
        let home = d.join("Програми/Skynet");
        put(&home, "Skynet.exe", "old");
        put(&home, "core/.env", "KEY");
        put(&home, "core/skynet/removed.py", "old");
        put(&home, "core/plugins/mine.json", "mine");
        let i = index(&s).unwrap();
        assert_eq!(i.version, "1.2.3");
        let p = Progress::default();
        unpack(&s, &i, &home, &p).unwrap();
        assert_eq!(fs::read_to_string(home.join("Skynet.exe")).unwrap(), "old", "nothing changes before place()");
        place(&home).unwrap();
        let read = |n: &str| fs::read_to_string(home.join(n)).unwrap();
        assert_eq!((read("Skynet.exe"), read("core/.env"), read("core/plugins/mine.json"), read("python/python.exe")), ("new".into(), "KEY".into(), "mine".into(), "new".into()));
        assert!(!home.join("core/skynet/removed.py").exists() && !home.join(".new").exists());
        assert!(p.done.load(Ordering::Relaxed) > 0);

        put(&home, "notes.txt", "the person's");
        uninstall(&home, true).unwrap();
        assert!(!home.join("Skynet.exe").exists() && !home.join("python").exists());
        assert!(home.join("core/.env").exists() && home.join("notes.txt").exists());
        uninstall(&home, false).unwrap();
        assert!(!home.join("core").exists() && home.join("notes.txt").exists());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn a_damaged_or_cut_file_installs_nothing() {
        let d = temp("broken");
        let s = setup(&d, &[pack(&[("Skynet.exe", &"text ".repeat(9000))])]);
        let good = fs::read(&s).unwrap();
        fs::write(&s, &good[..good.len() - 5]).unwrap();
        assert!(index(&s).is_err());
        let mut bad = good.clone();
        bad[70] ^= 0xff; // inside the pack
        fs::write(&s, bad).unwrap();
        let home = d.join("app");
        assert!(unpack(&s, &index(&s).unwrap(), &home, &Progress::default()).is_err());
        assert!(!home.join(".new").exists() && !home.join("Skynet.exe").exists());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn cancel_stops_and_cleans() {
        let d = temp("cancel");
        let s = setup(&d, &[pack(&[("Skynet.exe", "x")])]);
        let p = Progress::default();
        p.cancel.store(true, Ordering::Relaxed);
        assert!(unpack(&s, &index(&s).unwrap(), &d.join("app"), &p).is_err());
        assert!(!d.join("app/.new").exists());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn moving_takes_the_keys_and_never_confuses_folders() {
        let d = temp("move");
        put(&d, "old/core/.env", "KEY");
        put(&d, "old/core/mcp_servers.json", "old");
        put(&d, "new/core/mcp_servers.json", "new");
        carry(&d.join("old"), &d.join("new")).unwrap();
        let read = |n: &str| fs::read_to_string(d.join(n)).unwrap();
        assert_eq!((read("new/core/.env"), read("new/core/mcp_servers.json")), ("KEY".into(), "new".into()));
        assert_eq!(place_of(&d.join("old"), &d.join("new")), Place::Apart);
        assert_eq!(place_of(&d.join("old"), &d.join("new/../old")), Place::Same);
        assert_eq!(place_of(&d.join("old"), &d.join("OLD")), Place::Same);
        assert_eq!(place_of(&d.join("old"), &d.join("old/core/Skynet")), Place::Inside);
        assert_eq!(place_of(&d.join("old/x"), &d.join("old")), Place::Inside);
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn never_into_a_folder_with_other_files() {
        let d = temp("folder");
        put(&d, "Games/save.dat", "x");
        put(&d, "Skynet/photo.jpg", "x");
        assert_eq!(own_folder(&d.join("Games")), d.join("Games/Skynet"));
        assert_eq!(own_folder(&d.join("Skynet")), d.join("Skynet/Skynet"));
        assert!(check_folder(&d.join("Games")).is_err());
        assert!(check_folder(&d.join("Games/Skynet")).is_ok());
        assert_eq!(own_folder(&d.join("Games/Skynet")), d.join("Games/Skynet"));
        assert!(check_folder(Path::new("relative")).is_err());
        fs::remove_dir_all(d).unwrap();
    }
}
