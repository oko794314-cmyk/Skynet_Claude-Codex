"""Збирає сайт у site/dist: сторінка + справжній інтерфейс з desktop/ui/v2 як демо. Запуск: python site/build.py [тека]"""
import json
import re
import shutil
import sys
from pathlib import Path

SITE = Path(__file__).resolve().parent
DIST, APP = Path(sys.argv[1]) if len(sys.argv) > 1 else SITE / "dist", SITE.parent / "desktop" / "ui" / "v2"

shutil.copytree(APP, DIST / "app", ignore=shutil.ignore_patterns("solo", "README.md", "index.html"), dirs_exist_ok=True)
(DIST / "img").mkdir(exist_ok=True)
(DIST / "mascot").mkdir(exist_ok=True)
shutil.copy(APP.parent / "mascot" / "mascot.js", DIST / "mascot" / "mascot.js")
shutil.copy(APP.parent / "ring.js", DIST / "ring.js")  # v2 бере його з теки над собою
shutil.copytree(APP.parent / "isle", DIST / "isle", dirs_exist_ok=True)  # острівець угорі демо; його сусід там зветься app, а не v2
for f in (*(DIST / "isle").glob("*.js"), *(DIST / "isle").glob("*.css")):
    f.write_text(f.read_text(encoding="utf-8").replace("../v2/core/", "../app/core/"), encoding="utf-8")
for name in ("index.html", "style.css", "main.js"):
    shutil.copy(SITE / name, DIST / name)
used = set(re.findall(r"img/([\w-]+\.webp)", (SITE / "index.html").read_text(encoding="utf-8"))) | {f.name for f in (SITE / "img").glob("home-*.webp")}
for name in used:
    shutil.copy(SITE / "img" / name, DIST / "img" / name)
shutil.copy(SITE / "demo.js", DIST / "app" / "demo.js")
page = (APP / "index.html").read_text(encoding="utf-8")
boot = '<script type="module" src="boot.js">'
assert boot in page, "desktop/ui/v2/index.html змінився: демо не знає, де запуск"
page = page.replace(boot, '<script>try { localStorage.setItem("sk2.welcomed", "true") } catch {}</script>\n' + boot)
(DIST / "app" / "demo.html").write_text(page.replace("</body>", '<script type="module" src="demo.js"></script>\n</body>'), encoding="utf-8")
# Пульт адміністратора: ніде не згаданий і не в пошуку. Захищає його не адреса, а правила бази (deploy/firebase/rules.py).
home = json.loads((SITE.parent / "skynet_core" / "accounts" / "home.json").read_text(encoding="utf-8"))
desk = (SITE / "pult-7k3m9x" / "index.html").read_text(encoding="utf-8")
for mark, value in (("__APIKEY__", home["apiKey"]), ("__DATABASE__", home["databaseURL"]), ("__DBHOST__", home["databaseURL"]), ("__AUTH__", "https://identitytoolkit.googleapis.com")):
    desk = desk.replace(mark, value)
(DIST / "pult-7k3m9x").mkdir(exist_ok=True)
(DIST / "pult-7k3m9x" / "index.html").write_text(desk, encoding="utf-8")
files = [f for f in DIST.rglob("*") if f.is_file()]
print(f"{len(files)} файлів, {sum(f.stat().st_size for f in files) / 1e6:.1f} МБ → {DIST}")
