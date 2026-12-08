from datetime import date
from types import SimpleNamespace

from skynet_core import usage


def test_usage_adds_up_per_day_and_model(tmp_path):
    usage.configure(tmp_path)
    try:
        spent = SimpleNamespace(prompt_tokens=100, completion_tokens=20)
        usage.record("a", spent, date(2026, 12, 5))
        usage.record("a", spent, date(2026, 12, 5))
        usage.record("b", spent, date(2026, 12, 6))
        s = usage.summary()
        assert s["days"]["2026-12-05"] == {"input": 200, "output": 40, "requests": 2}
        assert s["models"][0] == {"model": "a", "input": 200, "output": 40, "requests": 2}
    finally:
        usage.configure(None)


def test_nothing_is_written_before_configure():
    usage.configure(None)
    usage.record("a", SimpleNamespace(prompt_tokens=1, completion_tokens=1))
    assert usage.summary() == {"days": {}, "models": []}
