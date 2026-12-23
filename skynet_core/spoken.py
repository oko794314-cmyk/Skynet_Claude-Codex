"""Ukrainian text as it is said: the voice model reads letters well, but digits, units and signs it guesses."""

from __future__ import annotations

import re

ONES = ["нуль", "один", "два", "три", "чотири", "п'ять", "шість", "сім", "вісім", "дев'ять", "десять", "одинадцять", "дванадцять",
        "тринадцять", "чотирнадцять", "п'ятнадцять", "шістнадцять", "сімнадцять", "вісімнадцять", "дев'ятнадцять"]
TENS = ["", "", "двадцять", "тридцять", "сорок", "п'ятдесят", "шістдесят", "сімдесят", "вісімдесят", "дев'яносто"]
HUNDREDS = ["", "сто", "двісті", "триста", "чотириста", "п'ятсот", "шістсот", "сімсот", "вісімсот", "дев'ятсот"]
BIG = [(10**9, ("мільярд", "мільярди", "мільярдів"), "m"), (10**6, ("мільйон", "мільйони", "мільйонів"), "m"),
       (1000, ("тисяча", "тисячі", "тисяч"), "f")]
# stems of ordinals; the ending is added: -ий/-а/-ої/-ій/-ого/-ому
ORD = ["нульов", "перш", "друг", "трет", "четверт", "п'ят", "шост", "сьом", "восьм", "дев'ят", "десят", "одинадцят", "дванадцят",
       "тринадцят", "чотирнадцят", "п'ятнадцят", "шістнадцят", "сімнадцят", "вісімнадцят", "дев'ятнадцят"]
ORD_TENS = ["", "", "двадцят", "тридцят", "сороков", "п'ятдесят", "шістдесят", "сімдесят", "вісімдесят", "дев'яност"]
ORD_HUNDREDS = ["", "сот", "двохсот", "трьохсот", "чотирьохсот", "п'ятисот", "шестисот", "семисот", "восьмисот", "дев'ятисот"]
MONTHS = ["січня", "лютого", "березня", "квітня", "травня", "червня", "липня", "серпня", "вересня", "жовтня", "листопада", "грудня"]
# sign: (one, two, five, after a decimal), gender
UNITS: dict[str, tuple[tuple[str, str, str, str], str]] = {
    "грн": (("гривня", "гривні", "гривень", "гривні"), "f"), "₴": (("гривня", "гривні", "гривень", "гривні"), "f"),
    "$": (("долар", "долари", "доларів", "долара"), "m"), "€": (("євро",) * 4, "n"),  # type: ignore[dict-item]
    "%": (("відсоток", "відсотки", "відсотків", "відсотка"), "m"),
    "°C": (("градус", "градуси", "градусів", "градуса"), "m"), "°": (("градус", "градуси", "градусів", "градуса"), "m"),
    "км/год": (("кілометр на годину", "кілометри на годину", "кілометрів на годину", "кілометра на годину"), "m"),
    "м/с": (("метр за секунду", "метри за секунду", "метрів за секунду", "метра за секунду"), "m"),
    "км": (("кілометр", "кілометри", "кілометрів", "кілометра"), "m"), "м": (("метр", "метри", "метрів", "метра"), "m"),
    "см": (("сантиметр", "сантиметри", "сантиметрів", "сантиметра"), "m"), "мм": (("міліметр", "міліметри", "міліметрів", "міліметра"), "m"),
    "кг": (("кілограм", "кілограми", "кілограмів", "кілограма"), "m"), "г": (("грам", "грами", "грамів", "грама"), "m"),
    "л": (("літр", "літри", "літрів", "літра"), "m"), "мл": (("мілілітр", "мілілітри", "мілілітрів", "мілілітра"), "m"),
    "КБ": (("кілобайт", "кілобайти", "кілобайтів", "кілобайта"), "m"), "МБ": (("мегабайт", "мегабайти", "мегабайтів", "мегабайта"), "m"),
    "ГБ": (("гігабайт", "гігабайти", "гігабайтів", "гігабайта"), "m"), "ТБ": (("терабайт", "терабайти", "терабайтів", "терабайта"), "m"),
    "год": (("година", "години", "годин", "години"), "f"), "хв": (("хвилина", "хвилини", "хвилин", "хвилини"), "f"),
    "сек": (("секунда", "секунди", "секунд", "секунди"), "f"), "с": (("секунда", "секунди", "секунд", "секунди"), "f"),
    "мс": (("мілісекунда", "мілісекунди", "мілісекунд", "мілісекунди"), "f"),
    "тис": (("тисяча", "тисячі", "тисяч", "тисячі"), "f"), "млн": (("мільйон", "мільйони", "мільйонів", "мільйона"), "m"),
    "млрд": (("мільярд", "мільярди", "мільярдів", "мільярда"), "m"), "шт": (("штука", "штуки", "штук", "штуки"), "f"),
}
SHORT = {"т. д.": "так далі", "т.д.": "так далі", "т. п.": "таке подібне", "т.п.": "таке подібне", "т. зв.": "так званий", "напр.": "наприклад",
         "ім.": "імені", "вул.": "вулиця", "просп.": "проспект", "буд.": "будинок", "хв.": "хв", "год.": "год", "грн.": "грн", "тис.": "тис",
         "GB": "ГБ", "MB": "МБ", "KB": "КБ", "TB": "ТБ", "UAH": "грн", "USD": "$", "EUR": "€", "°С": "°C"}
LETTERS = dict(zip("абвгґдеєжзиіїйклмнопрстуфхцчшщюя", ["а", "бе", "ве", "ге", "ґе", "де", "е", "є", "же", "зе", "и", "і", "ї", "йот", "ка", "ел",
               "ем", "ен", "о", "пе", "ер", "ес", "те", "у", "еф", "ха", "це", "че", "ша", "ща", "ю", "я"], strict=True))
FEMININE = re.compile(r"(?:годин|хвилин|секунд|гривн|гривен|людин|справ|задач|зустріч|пісн|верс|сторін|сторон|нотат|карт|книг|вкладк|програм|папк|"
                      r"фотограф|картин|помилк|спроб|кімнат|новин|серія|серії|тисяч|машин|статт|сесі|копі|дитин|дій|дія|дії|кав|кнопк|опці)", re.I)
NEUTER = re.compile(r"(?:повідомлен|завдан|питан|відео|фото|місц|вікн|слов|посилан|нагадуван|оновлен|замовлен|пив)", re.I)


def number(n: int, gender: str = "m") -> str:
    """234 -> двісті тридцять чотири. Gender matters for one and two."""
    if n < 0:
        return f"мінус {number(-n, gender)}"
    if n == 0:
        return ONES[0]
    out: list[str] = []
    for size, forms, g in BIG:
        if n >= size:
            k, n = divmod(n, size)
            out.append(forms[0] if k == 1 else f"{number(k, g)} {plural(k, *forms)}")
    if n >= 100:
        out.append(HUNDREDS[n // 100])
        n %= 100
    if n >= 20:
        out.append(TENS[n // 10])
        n %= 10
    if n:
        out.append({("f", 1): "одна", ("n", 1): "одне", ("f", 2): "дві"}.get((gender, n), ONES[n]))
    return " ".join(out)


def plural(n: int, one: str, few: str, many: str) -> str:
    n = abs(n) % 100
    if n % 10 == 1 and n != 11:
        return one
    return few if n % 10 in (2, 3, 4) and not 12 <= n <= 14 else many


def ordinal(n: int, end: str) -> str:
    """(24, 'ого') -> двадцять четвертого; (19, 'ій') -> дев'ятнадцятій."""
    head = ""
    if n >= 1000 and n % 1000:
        head, n = number(n - n % 1000) + " ", n % 1000
    elif n >= 1000:
        k = n // 1000
        return ({1: "", 2: "двох", 3: "трьох", 4: "чотирьох"}.get(k) if k < 5 else number(k)) + f"тисячн{end}"  # type: ignore[operator]
    if n >= 100 and n % 100:
        head, n = head + HUNDREDS[n // 100] + " ", n % 100
    if n >= 100:
        stem = ORD_HUNDREDS[n // 100]
    elif n >= 20 and n % 10:
        head, stem = head + TENS[n // 10] + " ", ORD[n % 10]
    else:
        stem = ORD_TENS[n // 10] if n >= 20 else ORD[n]
    if stem == "трет":  # the only soft one
        end = {"ий": "ій", "а": "я", "ої": "ьої", "ій": "ій", "ого": "ього", "ому": "ьому"}[end]
    return f"{head}{stem}{end}"


def _whole(text: str) -> int:
    return int(re.sub(r"\D", "", text))


NUM = r"\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?!\d)|\d+"
_UNIT = "|".join(sorted((re.escape(u) for u in UNITS), key=len, reverse=True))


def _digits(s: str) -> str:
    return " ".join(ONES[int(c)] for c in s if c.isdigit())


def _amount(m: re.Match[str]) -> str:
    sign, whole, part, unit = "мінус " if m["sign"] else "", m["whole"], m["part"], m["unit"]
    forms, gender = UNITS[unit] if unit else (None, "m")
    if part:
        tail = ("нуль " * (len(part) - len(part.lstrip("0"))) + (number(int(part)) if int(part) else "")).strip()
        return f"{sign}{number(_whole(whole))} кома {tail}{' ' + forms[3] if forms else ''}"
    if re.fullmatch(r"0\d+|\d{8,}", whole):  # a code or a phone number
        return _digits(whole) + (f" {forms[2]}" if forms else "")
    n = _whole(whole)
    if forms:
        return f"{sign}{number(n, gender)} {plural(n, *forms[:3])}"
    after = m.string[m.end():m.end() + 24].lstrip()
    gender = "f" if FEMININE.match(after) else "n" if NEUTER.match(after) else "m"
    return f"{sign}{number(n, gender)}"


def _clock(m: re.Match[str]) -> str:
    h, mm = int(m[2]), int(m[3])
    if h > 23 or mm > 59:
        return m[0]
    before = (m[1] or "").strip().lower()
    end = "ій" if before in ("о", "об", "по", "на") and before != "на" else "ої" if before in ("до", "після", "від", "з", "із", "близько") else "у" if before == "на" else "а"
    said = f"{ordinal(h, 'а')[:-1]}{'ю' if ordinal(h, 'а').endswith('я') else 'у'}" if end == "у" else ordinal(h, end)
    minutes = "" if mm == 0 else f" нуль {number(mm, 'f')}" if mm < 10 else f" {number(mm, 'f')}"
    return f"{m[1] or ''}{said}{minutes}"


def _date(m: re.Match[str]) -> str:
    d, mon = int(m[1]), int(m[2])
    if not (1 <= d <= 31 and 1 <= mon <= 12):
        return m[0]
    year = f" {ordinal(int(m[3]), 'ого')} року" if m[3] else ""
    return f"{ordinal(d, 'ого')} {MONTHS[mon - 1]}{year}"


def _year(m: re.Match[str]) -> str:
    end = {"рік": "ий", "року": "ого", "році": "ому", "р.": "ого", "роком": "им"}[m[2].lower()]
    n = int(m[1])
    said = ordinal(n, "ого")[:-3] + "им" if end == "им" else ordinal(n, end)
    return f"{said} {'року' if m[2] == 'р.' else m[2]}"


def _letters(m: re.Match[str]) -> str:
    return "-".join(LETTERS.get(c, c) for c in m[0].lower())


def aloud(text: str) -> str:
    """The same text with every number, unit and sign written as a word."""
    text = re.sub(r"[\u02bc\u2019\u2018`]", "'", text)
    text = re.sub("[\U0001f000-\U0001ffff\u2600-\u27bf\ufe0f\u200d]+", " ", text)
    for a, b in SHORT.items():
        text = re.sub(rf"(?<![\w.]){re.escape(a)}(?!\w)", b, text)
    text = re.sub(r"(?<![.!?…:;,])\s*\n+\s*", ". ", text.strip())
    text = re.sub(r"\b\d+(?:\.\d+){3,}\b|\b\d{1,3}\.\d{1,3}\.\d{1,3}\b(?!\d)", lambda m: m[0].replace(".", " , "), text)  # 2.0.4
    text = re.sub(r"\b(\d{4})-(\d\d)-(\d\d)\b", r"\3.\2.\1", text)
    text = re.sub(r"\b(\d{1,2})\.(\d\d)\.(\d{4})\b(?:\s*(?:року|р\.))?", _date, text)
    text = re.sub(r"\b(\d{1,2})\.(0[1-9]|1[0-2])\b(?!\s*(?:%|" + _UNIT + r")(?!\w))(?![.,]?\d)()", _date, text)
    text = re.sub(rf"\b(\d{{1,2}})(?=\s+(?:{'|'.join(MONTHS)})\b)", lambda m: ordinal(int(m[1]), "ого"), text)
    text = re.sub(r"(?i)((?<!\w)(?:о|об|по|на|до|після|від|з|із|близько)\s+)?\b(\d{1,2}):([0-5]\d)\b(?::\d\d)?", _clock, text)
    text = re.sub(r"\b([12]\d{3})\s+(рік|року|році|роком|р\.)(?!\w)", _year, text)
    text = re.sub(r"\b([12]\d{3})-(?:го|й|му)\b", lambda m: ordinal(int(m[1]), "ого" if "го" in m[0] else "ому" if "му" in m[0] else "ий"), text)
    text = re.sub(r"\b(\d{1,3})-(го|й|ий|а|ї|ої|ій|му|ому)\b",
                  lambda m: ordinal(int(m[1]), {"го": "ого", "й": "ий", "ї": "ої", "му": "ому"}.get(m[2], m[2])), text)
    text = re.sub(r"№\s*", "номер ", text)
    text = re.sub(r"([$€₴])\s?(" + NUM + r")((?:[.,]\d+)?)", r"\2\3 \1", text)
    text = re.sub(r"(?<=\d)\s*[-–—]\s*(?=\d)", " — ", text)
    text = re.sub(r"(?<=\d)\s*[x×*]\s*(?=\d)", " на ", text)
    text = re.sub(rf"(?P<sign>(?<![\w\d])[-−](?=\d))?(?<![\d])(?P<whole>{NUM})(?:[.,](?P<part>\d{{1,4}})(?![\d.]))?(?:\s?(?P<unit>{_UNIT})(?!\w))?", _amount, text)
    for a, b in {"%": " відсотків", "&": " і ", "+": " плюс ", "=": " дорівнює ", "→": ", ", "≈": " приблизно ", "°": " градусів", "/": " ", "\\": " "}.items():
        text = text.replace(a, b)
    if text != text.upper():  # not a shouted headline
        text = re.sub(r"\b(?=[А-ЯҐЄІЇ]{2,5}\b)(?:[А-ЯҐЄІЇ]{2,3}|[БВГҐДЖЗЙКЛМНПРСТФХЦЧШЩ]{4,5})\b", _letters, text)
    return re.sub(r"\s+([,.!?;:])", r"\1", re.sub(r"\s+", " ", text)).strip()
