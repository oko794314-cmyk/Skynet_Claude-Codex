"""What people really say for a plain command: «ну згорни мені вже всі ці вікна, будь ласка», «сверни окна», «звук на сорок».

`protocols.quick` knows the exact phrases; this module knows the words. A command counts only when EVERY word of it is
known here (the verb, the thing, how much, or a filler), so a question, a «не», a past tense or anything extra still goes
to the model instead of being done by mistake. Pure text work, well under a millisecond: safe to call on every guess of
the speech recognizer.
"""
from __future__ import annotations

import re
from typing import Any

Step = tuple[str, dict[str, Any]]

WAKE = r"(?:скайнет\w{0,2}|скай ?нет|skynet|скай)"
FILL = re.compile(r"(?:ну|от|ось|а|ей|хей|гей|ок|окей|о|так|да|то|слухай|слушай|блін|блин|бляха|коротше|короче|чувак|бро|друже|типу|типа|просто|вже|уже|"
                  r"зараз|сейчас|негайно|може|тільки|у|самого|самому|дуже|занадто|ммм|мм|ем|че|чё|одразу|зразу|терміново|швидко|швиденько|быстро|моментально|будь|ласка|пліз|плиз|плз|пожалуйста|прошу|ти|можеш|можешь|"
                  r"можна|чи|міг|би|давай|давайте|мені|мне|нам|для|мене|меня|треба|потрібно|хочу|щоб|ще|же|ж|ка|ка-но|і|й|та|там|тут|цей|ця|ці|це|цю|оці|эти|свої|мої|мій|моя|моє|твій)")
PAST = re.compile(r"(?!(?:постав|вистав|добав|прибав|збав)$)\w+(?:ив|ав|ув|ила|ала|ула|или|али|ули|лося|вся)")
ALL = r"(?:все|всі|всіх|усе|усі|всьо|всё|абсолютно|повністю|відкриті|открытые|інші|решту)"
WINDOWS = r"(?:вікна|вікон|окна|окон|вкладки|вкладок|програми|программы|екрані|екран|экране|на)"
SONG = r"(?:музик\w|музон\w?|пісн\w{1,2}|пісен\w*|песн\w{1,2}|трек\w{0,2}|плеєр\w?|саундтрек)"
SOUND = r"(?:звук\w?|гучн\w+|гучност\w|громкост\w|голосн(?:ість|ості)|музик\w|на|до|комп\w*|пк|ноут\w*|систем\w)"
SCREEN = r"(?:екран\w?|экран\w?|яскравість|яскравості|яркость|яркости|на|до)"
SET = r"(?:пост[ао]в\w*|поставь|вистав\w*|встанов\w*|установ\w*|зроб\w+|сделай\w*)"
ON = r"(?:ввімкн\w+|увімкн\w+|вмикай|включ\w+|вруб\w*|постав\w*|поставь|запуст\w+|пуст\w+|заграй|грай|поверн\w+|верн\w+)"
OFF = r"(?:в[ие]мкн\w+|вимикай|виключ\w+|выключ\w+|вируб\w*|выруб\w*|прибер\w*|убер\w*|заглуш\w*)"
UPWARD = r"(?:(?:на)?більш\w*|больш\w*|вищ\w+|выше|плюс|\+|додай\w*|добав\w*|прибав\w*|збільш\w*|увелич\w*|підніми|підвищ\w*|підкрути|подними)"
DOWNWARD = r"(?:(?:на)?менш\w*|меньш\w*|нижч\w+|ниже|мінус|минус|збав\w*|зменш\w*|уменьш\w*|опусти|убав\w*|зниз\w*|приглуш\w*)"
LOUDER, QUIETER = r"(?:по)?(?:голосніш\w*|гучніш\w*|громче)", r"(?:по)?(?:тихіш\w*|тише)"
BRIGHTER, DARKER = r"(?:по)?(?:яскравіш\w*|світліш\w*|ярче)", r"(?:по)?(?:темніш\w*|тьмяніш\w*|темнее)"
MUCH = r"(?:сильно|набагато|значно|намного)"
STOP = r"(?:зупин\w*|спин\w+|стоп|останов\w*|пауз\w|пауза|призупин\w*)"
NEXT = r"(?:наступн\w+|следующ\w+|далі|дальше|інш\w{1,3}|друг(?:ий|ую|ой)|перемкн\w+|переключ\w+|скіп\w*|скип\w*|пропуст\w+)"
PREV = r"(?:попередн\w+|предыдущ\w+|минул\w{1,2}|назад)"
SOME = r"(?:якусь|якийсь|якісь|якось|щось|(?:що|что)-?(?:небудь|нибудь)|будь-як\w+|як\w{1,2}-?небудь|какую-то|какой-то|какую-нибудь|какой-нибудь|хорош\w*|нормальн\w+|класн\w+|гарн\w+|улюблен\w+|люблю|на|твій|смак|фоном|фонов\w+)"
BIT = r"(?:трохи|трошки|трішки|чуть|чуть-чуть|немного)"

UNITS = {"нуль": 0, "ноль": 0, "один": 1, "два": 2, "три": 3, "чотири": 4, "четыре": 4, "п'ять": 5, "пять": 5, "шість": 6, "шесть": 6, "сім": 7, "семь": 7,
         "вісім": 8, "восемь": 8, "дев'ять": 9, "девять": 9, "десять": 10, "п'ятнадцять": 15, "пятнадцать": 15}
TENS = {"двадцять": 20, "двадцать": 20, "тридцять": 30, "тридцать": 30, "сорок": 40, "п'ятдесят": 50, "пятьдесят": 50, "шістдесят": 60, "шестьдесят": 60,
        "сімдесят": 70, "семьдесят": 70, "вісімдесят": 80, "восемьдесят": 80, "дев'яносто": 90, "девяносто": 90, "сто": 100}
EDGE = {"максимум": 100, "максималк": 100, "максимальн": 100, "повну": 100, "полную": 100, "всю": 100, "мінімум": 10, "минимум": 10, "мінімальн": 10,
        "половину": 50, "половин": 50, "середин": 50}


def words(text: str) -> list[str]:
    """The meaningful words: no wake word, no fillers, numbers as digits."""
    t = re.sub(r"[’ʼ`]", "'", text.lower())
    t = re.sub(r"\bзробити хіше\b", "зроби тихіше", t)  # as the recognizer writes it
    t = re.sub(r"\b([зс]) (?=горн)", r"\1", t)
    t = re.sub(r"(?<!\S)[-−](?=\d)", "мінус ", t)
    t = re.sub(rf"^\W*{WAKE}\b|\b{WAKE}\W*$", " ", t)
    out: list[str] = []
    for w in re.findall(r"\d+|[^\W\d_]+(?:['-][^\W\d_]+)*|\S", t):
        if w in ",.!?;:%…\"«»—-" or FILL.fullmatch(w) or re.fullmatch(r"відсот\w*|процент\w*", w):
            continue
        if w in TENS:
            w = str(TENS[w])
        elif w in UNITS:
            if out and out[-1] in {str(x) for x in TENS.values() if x < 100} and UNITS[w] < 10:
                out[-1] = str(int(out[-1]) + UNITS[w])
                continue
            w = str(UNITS[w])
        out.append(w)
    return out


def _made_of(ws: list[str], *kinds: str) -> bool:
    """Every word is of one of the kinds, and every kind is there but the ones that start with «~»."""
    full = "|".join(k.removeprefix("~") for k in kinds)
    return all(re.fullmatch(full, w) for w in ws) and all(any(re.fullmatch(k, w) for w in ws) for k in kinds if not k.startswith("~"))


def _shift(ws: list[str]) -> Step | None:
    """«трохи тихіше», «додай гучності на 10», «екран темніше»: a change from what there is now, in one step."""
    numbers = [int(w) for w in ws if w.isdigit()]
    if "до" in ws or len(numbers) > 1 or numbers and not any(w in ("на", "+") or re.fullmatch(r"плюс|мінус|минус", w) for w in ws):
        return None  # «тихіше до 20», «гучніше 50» name the level itself
    size = numbers[0] if numbers else 25 if any(re.fullmatch(MUCH, w) for w in ws) else 4 if any(re.fullmatch(BIT, w) for w in ws) else 10
    if not 0 < size <= 100:
        return None
    rest = rf"{BIT}|{MUCH}|\d+|на|{SET}|ще"
    loud, light = r"звук\w{0,2}|гучн\w+|громкост\w|голосн(?:ість|ості)", r"яскрав(?:ість|ості|істю)|яркост\w"
    for sign, sure, asked in ((1, LOUDER, UPWARD), (-1, QUIETER, DOWNWARD)):
        if _made_of(ws, sure, f"~{rest}|{SOUND}|{ON}|{asked}|{SONG}") or _made_of(ws, asked, loud, f"~{rest}|{SOUND}|{SONG}|гучно|голосно|тихо") or \
                sign < 0 and _made_of(ws, r"приглуш\w*", f"~{rest}|{SONG}|{SOUND}|гучно|голосно"):
            return "volume_by", {"by": sign * size}
    for sign, sure, asked in ((1, BRIGHTER, UPWARD), (-1, DARKER, DOWNWARD)):
        if _made_of(ws, sure, f"~{rest}|{SCREEN}|{asked}") or _made_of(ws, asked, light, f"~{rest}|{SCREEN}"):
            return "brightness_by", {"by": sign * size}
    return None


def intent(text: str) -> list[Step] | None:
    """One plain command about windows, sound, brightness or music, however it is worded; None for anything else."""
    ws = words(text)
    if not ws or len(ws) > 8 or any(PAST.fullmatch(w) for w in ws):
        return None
    # «Загорни», «Взгорни», «з горни»: how the recognizer hears «згорни»; «розгорни» is the opposite and stays out
    hide = r"(?:(?:з|с|за|вз|вс|по|поз|в)?гор[нт]\w+|звер(?:ни|ніть|нути)|сверн\w+|сворач\w+|свер[тн]\w*|мінімізу\w+|схова\w+|ховай|спряч\w+|прибер\w*|убер\w*)"
    if _made_of(ws, hide, f"{ALL}|вікна|вікон|окна|вкладки|програми", f"~{WINDOWS}"):
        return [("window", {"action": "minimize_all"})]
    if _made_of(ws, r"робоч\w+|рабоч\w+", r"ст[іо]л\w{0,2}", "~покаж\\w*|перейд\\w+|вийд\\w+|на|до"):
        return [("window", {"action": "minimize_all"})]
    if _made_of(ws, r"розгор\w+|разверн\w+|поверн\w+|верн\w+|відкрий", r"вікна|вікон|окна|вкладки", f"~{ALL}|назад|обратно"):
        return [("window", {"action": "restore_all"})]

    if step := _shift(ws):
        return [step]
    level = next((int(w) for w in ws if w.isdigit()), None)
    if level is None:
        level = next((v for w in ws for k, v in EDGE.items() if w.startswith(k)), None)
    number = r"\d+|" + "|".join(k + r"\w*" for k in EDGE)
    if level is not None and level <= 100:
        change = f"{UPWARD}|{DOWNWARD}"  # «зменш гучність до 20»
        if _made_of(ws, rf"звук\w?|гучн\w+|громкост\w|голосн(?:ість|ості)|{LOUDER}|{QUIETER}", number, f"~{SET}|{ON}|{SOUND}|{change}"):
            return [("set_volume", {"percent": level})]
        if _made_of(ws, rf"яскрав\w+|яркост\w|{DARKER}", number, f"~{SET}|{SCREEN}|{change}"):
            return [("set_brightness", {"percent": level})]
        return None
    if _made_of(ws, rf"{OFF}|без|mute|м'ют|мют", r"звук\w?", f"~{SOUND}"):
        return [("media_key", {"action": "mute"})]
    if _made_of(ws, ON, r"звук\w?", "~назад|на|комп\\w*|пк|ноут\\w*"):
        return [("media_key", {"action": "unmute"})]

    if _made_of(ws, PREV, SONG, f"~{ON}|на") or _made_of(ws, r"попередн\w+|предыдущ\w+", SONG, f"~{ON}|на"):
        return [("music", {"action": "prev"})]
    if _made_of(ws, NEXT, SONG, f"~{ON}|на|{SOME}") or _made_of(ws, r"скіп\w*|скип\w*|пропуст\w+"):
        return [("music", {"action": "next"})]
    if _made_of(ws, f"{OFF}|{STOP}", SONG, "~постав\\w*|поставь|на") or _made_of(ws, STOP, "~постав\\w*|поставь|на") and ws != ["стоп"]:
        return [("music", {"action": "pause"})]
    if _made_of(ws, r"продовж\w*|віднов\w*|продолж\w*", SONG):
        return [("music", {"action": "play"})]
    if _made_of(ws, rf"{ON}|дай", SOME, f"~{SONG}") and not any(w == "на" for w in ws):  # «включи що-небудь»: not a question back, a song
        return [("playlist", {"action": "play"})]
    if _made_of(ws, r"заблок\w+|залоч\w*", r"комп\w*|пк|ноут\w*|екран|экран"):
        return [("lock_pc", {})]
    shot, show = r"скрін\w*|скрин\w*|заскрін\w*|screenshot", r"(?:скинь|кинь|покажи|дай|збережи|зніми|сфоткай|сфотографуй|сохрани|роби|снімок|знімок)"
    if _made_of(ws, shot, f"~{SET}|{show}|екран\\w?|экран\\w?") or _made_of(ws, r"знімок|снімок|снимок", r"екран\w?|экран\w?", f"~{SET}|{show}") or \
            _made_of(ws, r"зніми|сфоткай|сфотографуй|сфоткати|заскрін\w*", r"екран|экран"):
        return [("save_screenshot", {})]
    return None


LEAD = re.compile(r"(?:(?:ну|ммм|мм|ем|че|чё|може|от|а|ей|слухай|слушай|блін|коротше|чувак|бро|друже|просто|зараз|швидко|швиденько|ти|можеш|можешь|можеш мені|можна|чи|міг|би|давай|мені|треба|потрібно|хочу|щоб|прошу)[\s,]+)+")
VERBS = ((r"відкр[ио]й\w*|відкрити|відкриєш|відчини|открой\w*|открыть|одкрий", "відкрий"), (r"запусти\w*|запускай|запустіть|запустить|запуск|стартуй|стартани|старт", "запусти"),
         (r"закрий\w*|закрити|закриєш|закрой\w*|закрыть", "закрий"), (r"включи\w*|включай|ввімкн\w+|увімкн\w+|вмикай|вруби", "включи"),
         (r"зайди|зайти|заходь|перейди|перейти", "зайди"), (r"вимкни|вимкнути|виключи\w*|выключи\w*|вируб\w*|выруб\w*", "вимкни"))


def plain(text: str) -> str:
    """The same wish with the start and the end tidied: «слухай, можеш мені відкрити телеграм, будь ласка» → «відкрий телеграм»."""
    t = re.sub(r"[’ʼ`]", "'", " ".join(text.lower().split()))
    t = re.sub(rf"^\W*{WAKE}\b[\s,!.:-]*|[\s,]*\b{WAKE}\W*$", "", t)
    t = re.sub(r"[\s,]*\b(?:будь ласка|пожалуйста|пліз|плиз|плз|зараз|швидко|швиденько|бро|чувак|друже)\W*$", "", t)
    t = LEAD.sub("", t, count=1) if LEAD.match(t) else t
    t = re.sub(r"[!?.,…]+$", "", t).strip()
    head, _, last = t.rpartition(" ")
    if head and len(head.split()) <= 3 and any(re.fullmatch(f, last) for f, v in VERBS if v in ("відкрий", "запусти")) \
            and not any(re.fullmatch(f, head.split()[0]) for f, _ in VERBS):  # «Майнкрафт запустити»
        t = f"{last} {head}"
    first, _, rest = t.partition(" ")
    for forms, verb in VERBS:
        if rest and re.fullmatch(forms, first):
            rest = re.sub(r"^(?:мені|мне|нам|там|будь ласка,?) ", "", rest)
            if verb == "зайди":
                rest, verb = re.sub(r"^(?:в|у|на) ", "", rest), "відкрий"
            return f"{verb} {rest}"
    return t
