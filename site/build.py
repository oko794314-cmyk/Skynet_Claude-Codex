"""Збирає сайт у site/dist: сторінка + справжній інтерфейс з desktop/ui/v2 як демо. Запуск: python site/build.py"""
import shutil
from pathlib import Path

SITE = Path(__file__).resolve().parent
DIST, APP = SITE / "dist", SITE.parent / "desktop" / "ui" / "v2"

shutil.rmtree(DIST, ignore_errors=True)
shutil.copytree(APP, DIST / "app", ignore=shutil.ignore_patterns("solo", "README.md", "index.html"))
for name in ("img", "mascot"):
    shutil.copytree(SITE / name, DIST / name)
for name in ("index.html", "style.css", "main.js"):
    shutil.copy(SITE / name, DIST / name)
shutil.copy(SITE / "demo.js", DIST / "app" / "demo.js")
page = (APP / "index.html").read_text(encoding="utf-8")
(DIST / "app" / "demo.html").write_text(page.replace("</body>", '<script type="module" src="demo.js"></script>\n</body>'), encoding="utf-8")
files = [f for f in DIST.rglob("*") if f.is_file()]
print(f"{len(files)} файлів, {sum(f.stat().st_size for f in files) / 1e6:.1f} МБ → {DIST}")
