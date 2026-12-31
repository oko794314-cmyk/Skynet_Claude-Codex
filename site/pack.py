"""Інсталятори на самому сайті, зашифровані до релізу. Запуск: python site/pack.py <тека з файлами> <тека dl сайту> <файл ключа>

У dl/ лягають зашифровані частини й index.json. Ключ пишеться окремо і на сайт не йде:
щоб відкрити завантаження, його копіюють у dl/key.json (у момент релізу).
"""
import base64
import hashlib
import json
import os
import secrets
import sys
from pathlib import Path

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

PART = 90 * 1024 * 1024  # GitHub не приймає файл понад 100 МБ
src, out, keyfile = map(Path, sys.argv[1:4])
out.mkdir(parents=True, exist_ok=True)
# той самий ключ, що й минулого разу: тоді незмінений файл не треба викладати вдруге
old = json.loads((out / "index.json").read_text(encoding="utf-8")) if (out / "index.json").exists() else None
kept = json.loads(keyfile.read_text(encoding="utf-8")) if keyfile.exists() else None
if old and kept and old["id"] == kept["id"]:
    key, ident = base64.b64decode(kept["k"]), kept["id"]
else:
    old, key, ident = None, AESGCM.generate_key(256), secrets.token_hex(6)
index = {"id": ident, "version": "1.0.0", "files": {}}
for name in ("Skynet-Setup.exe", "Skynet.apk"):
    data = (src / name).read_bytes()
    digest, parts = hashlib.sha256(data).hexdigest(), []
    before = old["files"].get(name) if old else None
    if before and before.get("sha256") == digest:
        index["files"][name] = before
        continue
    for i in range(0, len(data), PART):
        iv = os.urandom(12)
        parts.append(f"{ident}-{digest[:8]}-{name.replace('.', '-')}-{len(parts)}.bin")
        (out / parts[-1]).write_bytes(iv + AESGCM(key).encrypt(iv, data[i:i + PART], None))
    index["files"][name] = {"size": len(data), "sha256": digest, "parts": parts}
(out / "index.json").write_text(json.dumps(index), encoding="utf-8")
keyfile.write_text(json.dumps({"id": ident, "k": base64.b64encode(key).decode()}), encoding="utf-8")
print(ident, {n: (f["size"], len(f["parts"])) for n, f in index["files"].items()})
