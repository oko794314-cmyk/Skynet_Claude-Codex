"""Маскот на робочому столі: сторінка, оболонка й дозволи мають знати одні й ті самі дії."""
import json
import re
from pathlib import Path

DESK = Path(__file__).resolve().parent.parent / "desktop"
RUST = DESK / "src-tauri" / "src"


def _read(*parts: str) -> str:
    return DESK.joinpath(*parts).read_text(encoding="utf-8")


def test_every_action_of_the_page_exists_in_the_shell():
    page = _read("ui", "pet.html") + _read("ui", "v2", "core", "pet.js")
    actions = set(re.findall(r"""["'](pet_[a-z]+)["']""", page))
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


def test_app_starts_the_pet_and_settings_turn_it_off():
    main, prefs, settings = (_read("ui", "v2", *p) for p in (("main.js",), ("core", "prefs.js"), ("tabs", "pet-set.js")))
    assert "startPet()" in main and "pet: true" in prefs
    for key in ("pet", "petTalk", "petStay"):
        assert f"pref('{key}')" in settings and key in settings
    assert "petBoard(b)" in _read("ui", "v2", "tabs", "settings.js")
    assert 'data-m="hide"' in _read("ui", "pet.html")


def test_app_and_pet_speak_the_same_words():
    app, page = _read("ui", "v2", "core", "pet.js"), _read("ui", "pet.html")
    sent = set(re.findall(r"send\(\{ type: '([a-z]+)'", app))
    told = set(re.findall(r'tell\(\{ type: "([a-z]+)"', page))
    assert sent >= {"say", "react", "conf", "mode", "hush"} and told >= {"hello", "press", "set", "today", "files"}
    assert not [w for w in sent if f'm.type === "{w}"' not in page]
    assert not [w for w in told if f"m.type === '{w}'" not in app]


def test_screen_is_told_again_when_the_page_is_ready():
    # сторінка вантажиться довше, ніж оболонка вперше описує екран: без повтору маскот чекав би руху миші
    rust = (RUST / "pet.rs").read_text(encoding="utf-8")
    back = rust.split('"pet_back" => {')[1].split('"pet_size"')[0]
    assert "ANEW.store(true" in back and "ANEW.swap(false" in rust
    assert _read("ui", "pet.html").rindex('desk("pet_back")') > _read("ui", "pet.html").index("pet = create(")


def test_every_move_has_a_name_a_pose_and_a_place_in_own_actions():
    from skynet_core.quick.mine import MOVES

    names = set(re.findall(r"(\w+): \['", _read("ui", "v2", "core", "pet.js").split("export const MOVES = {")[1].split("};")[0]))
    poses = _read("mascot", "src", "poses.js").split("export const ANIMATIONS = {")[1].split("}")[0]
    assert names == set(MOVES) and {"palm", "fish", "dj", "snow", "flip", "float", "sneeze", "sweep"} <= names
    assert not [n for n in names if not re.search(rf"\b{n}\b", poses)]
    brain = _read("ui", "skynet-pet-brain.js")
    assert "lastFun" in brain and '"palm"' in brain  # у вільний час він робить це й сам
