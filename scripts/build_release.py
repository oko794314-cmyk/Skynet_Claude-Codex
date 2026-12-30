"""Збирає встановлювач Скайнета для Windows: Skynet-Setup.exe.

Усередині програма, власний Python з усіма бібліотеками і ядро, тож на комп'ютері, куди його ставлять,
не потрібні ні Python, ні Rust, ні батники. Збирати можна на Windows або на Linux (крос-збірка).

Вікно встановлення своє, код у теці installer/. Потрібно: cargo (на Linux ще ціль x86_64-pc-windows-gnu
і mingw-w64), uv, інтернет.

    python scripts/build_release.py [--out тека]
"""

from __future__ import annotations

import argparse
import io
import json
import lzma
import os
import re
import shutil
import subprocess
import sys
import tarfile
import urllib.request
import zipfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PYTHON = "3.12.10"
# офіційна збірка CPython для Windows від python.org, опублікована в NuGet
PYTHON_URL = f"https://api.nuget.org/v3-flatcontainer/python/{PYTHON}/python.{PYTHON}.nupkg"
EXTRAS = "voice,desktop,browser,office,agent"
# що з репозиторію потрібне програмі під час роботи
CORE = ("skynet", "skynet_core", "desktop/ui", "extension", "plugins", "mcp_servers.example.json",
        ".env.example", "pyproject.toml", "README.md")


def run(*cmd: object, **kw) -> None:
    print("›", *cmd, flush=True)
    subprocess.run([str(c) for c in cmd], check=True, **kw)


def cargo(project: Path, target_dir: Path) -> Path:
    """Збирає проєкт Rust для Windows, вертає теку з готовими файлами."""
    cross = os.name != "nt"
    triple = ["--target", "x86_64-pc-windows-gnu"] if cross else []
    run("cargo", "build", "--release", "--locked", *triple, cwd=project,
        env={**os.environ, "CARGO_TARGET_DIR": str(target_dir)})
    return target_dir / ("x86_64-pc-windows-gnu/release" if cross else "release")


def build_window(stage: Path, target_dir: Path) -> None:
    built = cargo(ROOT / "desktop" / "src-tauri", target_dir)
    shutil.copy2(built / "skynet-desktop.exe", stage / "Skynet.exe")
    if (built / "WebView2Loader.dll").exists():  # лише для збірки mingw
        shutil.copy2(built / "WebView2Loader.dll", stage)


def add_python(stage: Path, cache: Path) -> None:
    package = cache / f"python-{PYTHON}.nupkg"
    if not package.exists():
        cache.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(PYTHON_URL) as r:
            data = r.read()
        zipfile.ZipFile(io.BytesIO(data)).testzip()
        package.write_bytes(data)
    home = stage / "python"
    with zipfile.ZipFile(package) as z:
        for item in z.infolist():
            if item.filename.startswith("tools/") and not item.is_dir():
                dest = home / item.filename[len("tools/"):]
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(z.read(item))
    # залежності з pyproject.toml, саме для Windows (з тими ж умовами sys_platform)
    wanted = cache / "requirements.txt"
    env = {**os.environ, "UV_PYTHON_DOWNLOADS": "never"}  # Python для збірки вже є: той, що запустив скрипт
    run("uv", "pip", "compile", ROOT / "pyproject.toml", "--python", sys.executable,
        *[a for e in EXTRAS.split(",") for a in ("--extra", e)],
        "--python-platform", "x86_64-pc-windows-msvc", "--python-version", PYTHON, "--quiet", "-o", wanted, env=env)
    run("uv", "pip", "install", "-r", wanted, "--target", home / "Lib" / "site-packages",
        "--python", sys.executable, "--python-platform", "x86_64-pc-windows-msvc", "--python-version", PYTHON,
        "--quiet", env=env)


def slim(stage: Path) -> None:
    """What only a developer needs: tests of the libraries, headers, import libraries, type stubs."""
    home = stage / "python"
    for folder in sorted(home.rglob("*"), reverse=True):
        if folder.is_dir() and folder.name in ("tests", "__pycache__"):
            shutil.rmtree(folder, ignore_errors=True)
    for pattern in ("*.lib", "*.pdb", "*.h", "*.pyi"):
        for f in home.rglob(pattern):
            f.unlink()
    shutil.rmtree(home / "include", ignore_errors=True)


def add_vc_runtime(stage: Path, cache: Path) -> None:
    """msvcp140.dll для комп'ютерів без Visual C++ Redistributable: без нього бібліотеки голосу не завантажаться.
    Береться з пакета msvc-runtime на PyPI (файли Microsoft, дозволені до поширення з програмою)."""
    wheel = cache / "msvc_runtime.whl"
    if not wheel.exists():
        with urllib.request.urlopen("https://pypi.org/pypi/msvc-runtime/json") as r:
            files = json.load(r)["urls"]
        url = next(f["url"] for f in files if f["filename"].endswith("cp312-cp312-win_amd64.whl"))
        with urllib.request.urlopen(url) as r:
            wheel.write_bytes(r.read())
    with zipfile.ZipFile(wheel) as z:
        for item in z.namelist():
            name = item.rsplit("/", 1)[-1].lower()
            if name.startswith("msvcp140") and name.endswith(".dll"):
                (stage / "python" / name).write_bytes(z.read(item))
    if not (stage / "python" / "msvcp140.dll").exists():
        sys.exit("У пакеті msvc-runtime не знайшлося msvcp140.dll")


def add_core(stage: Path) -> None:
    """Лише відстежувані git-ом файли: локальні ключі (.env) і чернетки в збірку не потрапляють."""
    files = subprocess.run(["git", "ls-files", "-z", "--", *CORE], cwd=ROOT, check=True,
                           capture_output=True).stdout.decode().split("\0")
    for name in filter(None, files):
        dest = stage / "core" / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(ROOT / name, dest)


def _pack(job: tuple[Path, list[str], Path]) -> tuple[Path, int]:
    """Один .tar.xz і скільки в ньому байтів до стискання."""
    stage, names, dest = job
    with lzma.open(dest, "wb", format=lzma.FORMAT_XZ, check=lzma.CHECK_CRC64,
                   filters=[{"id": lzma.FILTER_X86}, {"id": lzma.FILTER_LZMA2, "preset": 9, "dict_size": 1 << 26}]) as z:
        with tarfile.open(fileobj=z, mode="w|", format=tarfile.GNU_FORMAT) as tar:
            for name in names:
                info = tarfile.TarInfo(name)
                info.size, info.mode = (stage / name).stat().st_size, 0o644
                with open(stage / name, "rb") as f:
                    tar.addfile(info, f)
        size = z.tell()
    return dest, size


def pack_setup(stage: Path, setup: Path, target_dir: Path, work: Path, packs: int = 4) -> None:
    """Skynet-Setup.exe: маленька програма, до кінця якої дописано вікно і стиснуті файли (installer/window/src/work.rs).
    Архівів кілька, щоб і стискати, і розпаковувати їх одночасно."""
    built = cargo(ROOT / "installer", target_dir)
    # поруч лягають схожі файли (за типом), так вони стискаються краще
    files = sorted((p for p in stage.rglob("*") if p.is_file()), key=lambda p: (p.suffix.lower(), p.as_posix()))
    share = sum(f.stat().st_size for f in files) / packs + 1
    groups: list[list[str]] = [[] for _ in range(packs)]
    passed = 0
    for f in files:  # порівну за розміром, порядок зберігається
        groups[int(passed / share)].append(f.relative_to(stage).as_posix())
        passed += f.stat().st_size
    work.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(packs) as pool:
        done = list(pool.map(_pack, [(stage, g, work / f"{i}.tar.xz") for i, g in enumerate(groups) if g]))
    index = {"version": version(), "size": sum(size for _, size in done), "files": [], "packs": []}
    with open(setup, "wb") as out:
        out.write((built / "stub.exe").read_bytes())
        # бібліотека вікна та сама, що й у програми; без неї вікно зі збірки mingw не запуститься
        extra = [built / "window.exe", *(p for p in [stage / "WebView2Loader.dll"] if p.exists())]
        for kind, files in (("files", extra), ("packs", [f for f, _ in done])):
            for f in files:
                index[kind].append({"name": f.name, "at": out.tell(), "len": f.stat().st_size})
                with open(f, "rb") as part:
                    shutil.copyfileobj(part, out, 1 << 20)
        text = json.dumps(index).encode()
        out.write(text + len(text).to_bytes(8, "little") + b"SKYNET01")
    shutil.rmtree(work)


def version() -> str:
    return re.search(r'__version__ = "([^"]+)"', (ROOT / "skynet_core" / "__init__.py").read_text(encoding="utf-8"))[1]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", type=Path, default=ROOT / "dist")
    out = ap.parse_args().out.resolve()
    for tool in ("cargo", "uv", "git"):
        if not shutil.which(tool):
            sys.exit(f"Немає {tool}: cargo з https://rustup.rs, uv: pip install uv")
    stage = out / "stage"
    shutil.rmtree(stage, ignore_errors=True)
    stage.mkdir(parents=True)
    build_window(stage, out / "target")
    add_python(stage, out / "cache")
    add_vc_runtime(stage, out / "cache")
    slim(stage)
    add_core(stage)
    shutil.copy2(ROOT / "installer" / "icon.ico", stage / "Skynet.ico")
    setup = out / "Skynet-Setup.exe"
    pack_setup(stage, setup, out / "target-installer", out / "packs")
    print(f"Готово: {setup} ({setup.stat().st_size // 2**20} МБ)")


if __name__ == "__main__":
    main()
