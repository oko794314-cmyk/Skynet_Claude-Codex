"""Збирає сайт у site/dist: сторінка + справжній інтерфейс з desktop/ui/v2 як демо. Запуск: python site/build.py [тека]"""
import json
import re
import shutil
import sys
from html import escape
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
shutil.copy(SITE / "google122aebfd77cd3c12.html", DIST / "google122aebfd77cd3c12.html")  # Google Search Console
used = set(re.findall(r"img/([\w-]+\.webp)", (SITE / "index.html").read_text(encoding="utf-8"))) | {f.name for f in (SITE / "img").glob("home-*.webp")} | {f.name for f in (SITE / "img").glob("phone-*.webp")}
for name in used:
    shutil.copy(SITE / "img" / name, DIST / "img" / name)
if (SITE / "video").is_dir():  # рекламні ролики, якщо вже є
    shutil.copytree(SITE / "video", DIST / "video", dirs_exist_ok=True)
shutil.copy(SITE / "demo.js", DIST / "app" / "demo.js")
page = (APP / "index.html").read_text(encoding="utf-8")
boot = '<script type="module" src="boot.js">'
assert boot in page, "desktop/ui/v2/index.html змінився: демо не знає, де запуск"
page = page.replace(boot, '<script>try { localStorage.setItem("sk2.welcomed", "true"); localStorage.setItem("sk2.lang", JSON.stringify(new URLSearchParams(location.search).get("lang") === "en" ? "en" : "uk")) } catch {}</script>\n' + boot)
(DIST / "app" / "demo.html").write_text(page.replace("</body>", '<script type="module" src="demo.js"></script>\n</body>'), encoding="utf-8")
for name in ("icon.png", "og.jpg", "qr.svg"):
    shutil.copy(SITE / "img" / name, DIST / "img" / name)
(DIST / ".nojekyll").touch()  # GitHub Pages віддає файли як є
# щойно в home.json з’явиться адреса Skynet Free, сторінка перестає просити свій ключ
if json.loads((SITE.parent / "skynet_core" / "accounts" / "home.json").read_text(encoding="utf-8")).get("free"):
    main = (DIST / "main.js").read_text(encoding="utf-8")
    main, n = re.subn(r"\['Встав ключ моделі', '.*?'\]", "['Пиши, що зробити', 'Безкоштовна модель уже в акаунті, ключ не потрібен.']", main)
    html = (DIST / "index.html").read_text(encoding="utf-8")
    html, m = re.subn(r"<details><summary>Навіщо ключ моделі\?</summary>.*?</details>", "<details><summary>Чи потрібен ключ моделі?</summary><p>Ні, безкоштовна модель уже є в кожному акаунті, з часткою на день. Свій ключ можна додати в Налаштуваннях → Моделі.</p></details>", html)
    assert n == 1 and m == 1, "тексти про ключ змінилися, поправ build.py"
    (DIST / "main.js").write_text(main, encoding="utf-8")
    (DIST / "index.html").write_text(html, encoding="utf-8")
# news cards straight from the app's news.json, so the site and the app tell the same
news = json.loads((APP / "news.json").read_text(encoding="utf-8"))
MONTHS = [("січня", "January"), ("лютого", "February"), ("березня", "March"), ("квітня", "April"), ("травня", "May"), ("червня", "June"),
          ("липня", "July"), ("серпня", "August"), ("вересня", "September"), ("жовтня", "October"), ("листопада", "November"), ("грудня", "December")]
cards, news_words = [], {}
for item in news:
    y, m, d = item["date"].split("-")
    day, day_en = f"{int(d)} {MONTHS[int(m) - 1][0]} {y}", f"{int(d)} {MONTHS[int(m) - 1][1]} {y}"
    news_words.update({day: day_en, item["tag"]: item["en"]["tag"], item["title"]: item["en"]["title"], item["text"]: item["en"]["text"]})
    cards.append(f'<article><small><b>{escape(item["tag"], False)}</b><time datetime="{item["date"]}">{day}</time></small><h3>{escape(item["title"], False)}</h3><p>{escape(item["text"], False)}</p></article>')
page_uk = (DIST / "index.html").read_text(encoding="utf-8")
assert "<!--news-->" in page_uk, "у index.html немає місця для новин"
(DIST / "index.html").write_text(page_uk.replace("<!--news-->", "".join(cards)), encoding="utf-8")
# the public page: no internal notes, the demo speaks under a made-up name
URL = "https://skynet-releases.vercel.app/"
html = (DIST / "index.html").read_text(encoding="utf-8")
html = re.sub(r'<meta name="claude:search"[^>]*>\n', "", html)
(DIST / "index.html").write_text(html, encoding="utf-8")
profile = DIST / "app" / "core" / "profile.js"
text = profile.read_text(encoding="utf-8")
assert "'Svat'" in text and "'svat'" in text, "profile.js змінився: перевір імʼя в демо"
profile.write_text(text.replace("'Svat'", "'Марко'").replace("'svat'", "'marko'"), encoding="utf-8")
# English copy in en/: the same page with every text swapped through en.json
words = json.loads((SITE / "en.json").read_text(encoding="utf-8")) | news_words
ld = re.search(r'<script type="application/ld\+json">.*?</script>', html).group(0)
en = html.replace(ld, "\0")
def swap(m):
    s = m.group(2)
    return m.group(1) + (s.replace(s.strip(), words[s.strip()]) if s.strip() in words else s) + m.group(3)
en = re.sub(r'(>)([^<>]+)(<)', swap, en)
en = re.sub(r'(=")([^"<>]+)(")', swap, en)
left = [x for x in re.findall(r'[^<>"]*[А-Яа-яІіЇїЄєҐґ][^<>"]*', en)]
assert not left, f"нема перекладу в en.json: {left[:5]}"
en = en.replace("\0", ld).replace('<html lang="uk">', '<html lang="en">')
en = en.replace(f'rel="canonical" href="{URL}"', f'rel="canonical" href="{URL}en/"')
en = re.sub(r'<a class="lang"[^>]*>EN</a>', '<a class="lang" href="../" hreflang="uk" lang="uk">UA</a>', en)
en = re.sub(r'((?:src|href)=")(img/|app/|video/|style\.css|main\.js)', r'\1../\2', en).replace("url(app/", "url(../app/")
en = re.sub(r'src="\.\./img/((?:home-[a-z]+|phone-[a-z]+|capsule|flows|memory|modes|morning|music|plugins|tidy|week)\.webp)"',
            lambda m: f'src="../img/en/{m[1]}"' if (SITE / "img" / "en" / m[1]).exists() else m[0], en)
(DIST / "en").mkdir(exist_ok=True)
(DIST / "en" / "index.html").write_text(en, encoding="utf-8")
if (SITE / "img" / "en").is_dir():
    shutil.copytree(SITE / "img" / "en", DIST / "img" / "en", dirs_exist_ok=True)
(DIST / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
    + "".join(f"<url><loc>{URL}{p}</loc></url>" for p in ("", "en/")) + "</urlset>\n", encoding="utf-8")
(DIST / "robots.txt").write_text(f"User-agent: *\nAllow: /\nSitemap: {URL}sitemap.xml\n", encoding="utf-8")
# Пульт адміністратора: ніде не згаданий і не в пошуку. Захищає його не адреса, а правила бази (deploy/firebase/rules.py).
home = json.loads((SITE.parent / "skynet_core" / "accounts" / "home.json").read_text(encoding="utf-8"))
desk = (SITE / "pult-7k3m9x" / "index.html").read_text(encoding="utf-8")
for mark, value in (("__APIKEY__", home["apiKey"]), ("__DATABASE__", home["databaseURL"]), ("__DBHOST__", home["databaseURL"]), ("__AUTH__", "https://identitytoolkit.googleapis.com")):
    desk = desk.replace(mark, value)
(DIST / "pult-7k3m9x").mkdir(exist_ok=True)
(DIST / "pult-7k3m9x" / "index.html").write_text(desk, encoding="utf-8")
files = [f for f in DIST.rglob("*") if f.is_file()]
print(f"{len(files)} файлів, {sum(f.stat().st_size for f in files) / 1e6:.1f} МБ → {DIST}")
