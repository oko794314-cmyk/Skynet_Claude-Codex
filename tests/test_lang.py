import json
import re
from pathlib import Path

DICT = Path(__file__).resolve().parents[1] / "desktop" / "ui" / "v2" / "lang-en.json"


def test_dictionary_keeps_the_inserted_parts():
    words = json.loads(DICT.read_text(encoding="utf-8"))
    assert len(words) > 2000
    for uk, en in words.items():
        assert set(re.findall(r"\{\d+\}", en)) <= set(re.findall(r"\{\d+\}", uk)), uk
