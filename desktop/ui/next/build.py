"""Склеює прототип в один HTML, який відкривається подвійним кліком: python build.py куди.html"""
import base64
import pathlib
import re
import sys

root = pathlib.Path(__file__).parent
html = (root / "index.html").read_text(encoding="utf-8")
html = html.replace('<link rel="stylesheet" href="app.css">', "<style>\n" + (root / "app.css").read_text(encoding="utf-8") + "</style>")
mascot = base64.b64encode((root.parent / "look" / "mascot.png").read_bytes()).decode()
html = html.replace('<script src="core.js"></script>', f'<script>window.SK_MASCOT="data:image/png;base64,{mascot}";</script>\n<script src="core.js"></script>')
html = re.sub(r'<script src="([^"]+)"></script>', lambda m: "<script>\n" + (root / m[1]).read_text(encoding="utf-8") + "</script>", html)
pathlib.Path(sys.argv[1]).write_text(html, encoding="utf-8")
