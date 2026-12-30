"""The list of blocks in the scenario editor: each action once, and every block fits what the core can run."""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from skynet_core.scenarios.nodes import NODES

UI = Path(__file__).resolve().parents[1] / "desktop" / "ui" / "v2"
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="needs node")

STUB = """
globalThis.window = globalThis; globalThis.addEventListener = () => {}; globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.location = { search: '', hash: '', href: 'http://x/' }; globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.document = { documentElement: { dataset: {}, style: { setProperty() {} } }, addEventListener() {}, querySelector: () => null, body: {} };
"""


def node(code: str, data: object = None):  # type: ignore[no-untyped-def]
    src = f"{STUB}\nconst m = await import({json.dumps((UI / 'core' / 'blocks.js').as_uri())}); const data = {json.dumps(data)};\n{code}"
    done = subprocess.run(["node", "--input-type=module", "-e", src], capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)


def tool(name: str, *params: str) -> dict:
    return {"type": f"tool:{name}", "title": name, "category": "tool:system", "ports": ["out"], "params": [{"key": p, "type": "text"} for p in params]}


CATALOG = [*NODES, tool("set_volume", "percent"), tool("open_url", "url"), tool("music", "action", "query"), tool("open_app", "query")]


@pytest.mark.parametrize("catalog", [None, CATALOG])
def test_every_action_is_in_the_list_once(catalog):
    names = node("console.log(JSON.stringify(m.palette(data).map((b) => b.label)))", catalog)
    assert len(names) == len(set(names)) and len(names) > 40


def test_volume_has_a_ring_whichever_way_it_was_saved():
    kinds = node("console.log(JSON.stringify(['tool:set_volume', 'act:volume'].map((type) => m.blockOf({ type, params: {} }, data).params.map((p) => [p.key, p.kind]))))", CATALOG)
    assert kinds == [[["percent", "ring"]], [["value", "ring"]]]


def test_core_blocks_set_only_known_fields():
    known = {n["type"]: {p["key"] for p in n["params"]} for n in NODES}
    blocks = node("console.log(JSON.stringify(m.palette(data).map((b) => ({ type: b.type, keys: [...b.params.map((p) => p.key), ...Object.keys(b.set || {})] }))))", list(NODES))
    for b in blocks:
        assert set(b["keys"]) <= known[b["type"]], b["type"]


def test_english_knows_every_block():
    words = json.loads((UI / "lang-en.json").read_text(encoding="utf-8"))
    said = node("console.log(JSON.stringify([...m.palette(null).flatMap((b) => [b.label, b.hint, ...b.params.map((p) => p.label)]), ...Object.values(m.GROUPS).map((g) => g[0])]))")
    missing = {w for w in said if w and re.search("[А-Яа-яіїєґ]", w) and w not in words}
    assert not missing
