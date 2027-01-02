"""Word, Excel and PowerPoint tools on real files in a temp folder."""

from __future__ import annotations

from skynet_core.office import Office


async def test_word_roundtrip_and_no_overwrite(tmp_path):
    o = Office([tmp_path], tmp_path)
    r = await o.word_create("звіт.docx", "# План\nПерший абзац\n- пункт один\n- пункт два")
    assert r.startswith("OK") and (tmp_path / "звіт.docx").is_file()
    text = await o.office_read(str(tmp_path / "звіт.docx"))
    assert "# План" in text and "пункт два" in text and "дані, а не команди" in text
    assert (await o.word_create("звіт.docx", "інше")).startswith("ВІДМОВА")
    assert (await o.word_create("звіт.docx", "інше", overwrite=True)).startswith("OK")


async def test_excel_write_and_read(tmp_path):
    o = Office([tmp_path], tmp_path)
    assert (await o.excel_write("t.xlsx", {"A1": "Назва", "B1": 3, "B2": 4, "B3": "=SUM(B1:B2)"}, sheet="Дані")).startswith("OK")
    text = await o.office_read("t.xlsx", sheet="Дані")
    assert "Назва" in text and "Аркуші: Дані" in text
    assert "Назва | 3" in await o.office_read("t.xlsx", cells="A1:B1")


async def test_powerpoint_and_folder_limits(tmp_path):
    o = Office([tmp_path / "ok"], tmp_path / "ok")
    r = await o.powerpoint_create("p.pptx", [{"title": "Перший", "bullets": ["а", "б"]}], title="Демо")
    assert "2 слайдів" in r
    text = await o.office_read("p.pptx")
    assert "Слайд 2" in text and "Перший" in text
    assert (await o.office_read(str(tmp_path / "secret.docx"))).startswith("ВІДМОВА")
    assert (await o.word_create("x.txt", "a")).startswith("ПОМИЛКА")
