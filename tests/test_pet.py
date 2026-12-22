"""Маскот на робочому столі: сторінка, оболонка й дозволи мають знати одні й ті самі дії."""
import json
import re
from pathlib import Path

DESK = Path(__file__).resolve().parent.parent / "desktop"
RUST = DESK / "src-tauri" / "src"


def _read(*parts: str) -> str:
    return DESK.joinpath(*parts).read_text(encoding="utf-8")


def test_every_action_of_the_page_exists_in_the_shell():
    page = _read("ui", "pet.html") + _read("ui", "skynet-pet.js")
    actions = set(re.findall(r'"(pet_[a-z]+)"', page))
    shell = (RUST / "main.rs").read_text(encoding="utf-8") + (RUST / "pet.rs").read_text(encoding="utf-8")
    assert {"pet_show", "pet_hide", "pet_move", "pet_attach", "pet_hit"} <= actions
    assert not [a for a in actions if f'"{a}"' not in shell]


def test_pet_window_may_call_the_shell():
    cap = json.loads(_read("src-tauri", "capabilities", "popout.json"))
    assert "pet" in cap["windows"]
    assert cap["permissions"] == ["allow-desk-window", "core:event:allow-listen", "core:event:allow-unlisten"]


def test_shell_and_page_agree_on_window_size():
    box = re.search(r"BOX = \{ w: ([\d.]+), h: ([\d.]+)", _read("ui", "skynet-pet-brain.js"))
    unit = float(re.search(r"SIZES = \{[^}]*m: (\d+)", _read("ui", "skynet-pet-brain.js")).group(1))
    start = [float(re.search(rf"START_{k}: f64 = ([\d.]+)", (RUST / "pet.rs").read_text(encoding="utf-8")).group(1)) for k in "WH"]
    assert start == [round(float(v) * unit) for v in box.groups()]


def test_shell_never_reads_titles_of_other_windows():
    assert "GetWindowText" not in (RUST / "pet.rs").read_text(encoding="utf-8")


def test_page_is_wired_and_easy_to_turn_off():
    index, opts = _read("ui", "index.html"), _read("ui", "skynet-opts.js")
    assert 'src="skynet-pet.js"' in index and 'sw("pet"' in opts
    assert 'data-m="hide"' in _read("ui", "pet.html")
