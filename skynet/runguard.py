"""Rules of one run, kept in code: conversation or action, what a tool result really means, when to stop.

The model proposes; these rules decide whether the step may run and whether the run goes on.
"""
from __future__ import annotations

import re
from typing import Any

# Looking at the screen and driving mouse/keyboard: offered only when there is no direct tool for the task.
SCREEN_TOOLS = {"screenshot", "ui_elements", "click_element", "click_sequence", "click", "drag", "scroll", "type_here",
                "hover", "press_keys", "show_on_screen", "wait", "recall_place"}
# Tools that change nothing.
READONLY = {"find_files", "list_folder", "read_file", "file_info", "disk_space", "largest_files", "list_windows",
            "screenshot", "ui_elements", "browser_read", "fetch_page", "web_search", "system_info", "processes",
            "network_info", "list_reminders", "list_protocols", "memory_search", "memory_read", "memory_list",
            "capabilities", "plan", "weather", "currency_rate", "check_messages", "wait_for_user", "calculate", "audio_devices", "wait", "show_on_screen", "show_picture", "show_links", "recall_place", "more_tools"}
# How long the agent keeps trying: a failed step goes back to the model as «зміни підхід», only a dead end stops the run.
FAILS_IN_ROW, FAILS_TOTAL, BLOCKS_IN_ROW, IDLE_LOOKS = 6, 40, 3, 3
LOOKING = {"screenshot", "ui_elements", "browser_read", "list_windows", "wait", "more_tools", "show_picture", "show_links"}
CLICKS = {"click", "click_element", "click_sequence", "browser_click", "run_command"}

SCREEN_WORDS = ("куди тисн", "де тисн", "куди тиц", "екран", "экран", "скрін", "скрин", "клікн", "клацн", "кликн", "натисн", "нажми", "мишк", "мышк", "курсор",
                "перетяг", "прокрут", "гортай", "кнопк", "у вікні", "в вікні", "у програмі", "в програмі", "введи", "впиши",
                "заповни", "керуй", "калькулятор", "що відкрито", "телеграм", "telegram", "вайбер", "viber", "discord",
                "дискорд", "whatsapp", "месенджер", "в чат")
ACTION_WORDS = ("відкрий", "відкрити", "открой", "запусти", "увімкни", "вмикай", "включи", "вимкни", "закрий", "згорни",
                "розгорни", "перемкни", "знайди", "найди", "пошукай", "створи", "зроби", "сделай", "збережи", "запиши",
                "надішли", "відправ", "отправ", "напиши в", "напиши у", "надрукуй", "скопіюй", "перемісти", "перейменуй",
                "видали", "скачай", "завантаж", "нагадай", "постав", "замов", "купи", "забронюй", "прочитай", "покажи",
                "перевір", "зайди", "встанови", "почисти", "зміни", "поміняй", "відпиши", "скинь", "open ", "close ", "find ",
                "збери", "склади", "звертайся", "називай мене", "говори ", "відповідай", "запам'ятай", "запам’ятай", "перенеси", "додай", "прибери", "налаштуй", "запиши мене", "поклади", "онови", "включити", "поставити")
CLOSING = re.compile(r"закр|вимкн|виключ|вийди|вийти|заверш|убий|вбий|прибер|зупин|звільн|перезапус|лага|гальм|завис|close|kill|quit|exit")


def may_close(name: str, asked: str) -> bool:
    """Programs are closed only when the person speaks of closing: unsaved work is lost, and «я сідаю вчитися» is no reason."""
    return name not in ("close_app", "kill_process") or bool(CLOSING.search((asked or "").lower()))


MUSIC = re.compile(r"музи|пісн|песн|трек|плейл|playlist|мікс|\bmix|саунд ?клауд|soundcloud|spotify|спотіфа|audius|альбом|сингл|послуха|заграй|врубай|"
                   r"(?:увімкн|ввімкн|вмика|включ|постав|грай)|\bplay\b|music|song|lo-?fi|лоу?фай", re.I)
YES = re.compile(r"^\W*(так|ага|угу|давай|добре|ок|окей|ok|okay|yes|можна|звісно|хочу|go|вмикай|перше|друге|третє|\d)\b.{0,25}$", re.I)


OTHER = re.compile(r"\b(?:інш\w+|другу|не (?:цю|цей|це|то|той|ту)|далі|наступн\w*|ще\b|набрид\w*|переми?кни|зміни|поміняй|давай|хочу|запусти|постав)", re.I)


def may_play(asked: str, history: list[dict] = (), query: str = "", playing: bool = False) -> bool:
    """Music starts only when it was asked for: «сідаю працювати» is not a request for a song. A «так» counts when the
    question before it was about music."""
    asked = asked or ""
    if MUSIC.search(asked) or playing and OTHER.search(asked):
        return True
    from . import player

    named = {player.plain(w) for w in player.words(query)}
    if OTHER.search(asked) and len(named & {player.plain(w) for w in player.words(asked)}) * 2 >= max(len(named), 1):
        return True  # «хочу Скрябіна», «давай Imagine Dragons»
    before = next((str(m.get("text", "")) for m in reversed(list(history)) if m.get("role") == "assistant" and m.get("text")), "")
    return bool(YES.search(asked) and re.search(r"музи|пісн|трек|плейл|мікс|увімкн", before, re.I))


# «Скільки до Нового року» once opened an old countdown stream. A question is answered in words; a video, a film or a site
# is opened only for a person who asked to watch, play or open something.
NOUN = r"(?:відео|видео|ютуб|youtube|фільм|серіал|мульт|аніме|кіно\b|стрім|трансляц|кліп|трейлер|ролик|серію|серії|сезон|матч)"
WATCH = re.compile(rf"(?:увімкн|ввімкн|вмика|вмикни|включ|вруб|запуст|заграй|\bplay\b)\w*(?!\w* (?:мені )?(?:таймер|відлік|режим|звук|світл|гучн|вайфай|wi-?fi|bluetooth|блютуз|тем[ау]\b|голос|мікрофон))"
                   rf"|(?:хочу|хочеться|давай|будемо|можна|\bго) .{{0,20}}(?:подив|глян|дивит)|\bwatch\b|(?:відкр|откр|покаж|постав|знайд|найди|пошукай|подивимо|подивитис|глянут|скинь|порадь|\bopen|\bfind|\bshow)\w*\b.{{0,60}}{NOUN}"
                   r"|^\W*(?:(?:на|в|у) )?(?:ютуб|youtube|фільм|серіал|мультик|трейлер|кліп)\b", re.I)
NO_TUBE = re.compile(r"(?:\bне|\bбез|\bні)(?: \w+)?(?: (?:на|в|у|з))? (?:ютуб|youtube)", re.I)
SHOW_SITE = re.compile(r"відкр|откр|зайд|зайти|перейд|запуст|увімкн|вмик|включ|покаж|сайт|сторінк|посилан|ссилк|браузер|вкладк|https?://|\b[\w-]+\.(?:com|ua|net|org|io|tv|me)\b|ютуб|youtube|"
                       r"гугл|google|\bopen\b|\bshow\b", re.I)
QUESTION = re.compile(r"^\W*(?:(?:скайнет|skynet|скай|ну|а|слухай|чувак|блін|типу|скажи|підкажи|дай знати|розкажи|поясни)\W+)*"
                      r"(?:скільки|сколько|коли|когда|хто|кто|що таке|чому|почему|навіщо|котр|як(?:ий|а|е|і|ого|ою|ому|их)?\b|какой|какая|де\b|куди|звідки|чи\b|what|when|who|why|how|where)", re.I)
VIDEO_SITES = re.compile(r"youtube\.|youtu\.be|twitch\.|tiktok\.|vimeo\.|netflix\.|megogo\.|uaserial", re.I)


def is_question(text: str) -> bool:
    """A question for words: «коли …», «скільки …». «Як увімкнути відео» is one too, «увімкни відео» is not."""
    t = " ".join((text or "").split())
    return bool(QUESTION.match(t)) or t.endswith("?") and not re.search(r"\b(?:можеш|зможеш|можна)\b", t, re.I)


def may_show(name: str, args: dict[str, Any], asked: str, history: list[dict] = ()) -> str:
    """Why this tool may not open a video or a site now, or "". Reading a page in the background is always fine."""
    url = str(args.get("url", ""))
    tube = name == "play_youtube" or bool(VIDEO_SITES.search(url))
    if name not in ("play_youtube", "play_film", "open_url") and not (name == "browser_open" and tube):
        return ""
    asked = " ".join((asked or "").split())
    past = list(history)
    while past and not (past[-1].get("role") == "user" and not past[-1].get("auto")):
        past.pop()  # this turn's own words are not the question the person said «так» to
    before = next((str(m.get("text", "")) for m in reversed(past) if m.get("role") == "assistant" and m.get("text")), "")
    agreed = bool(YES.search(asked) and re.search(rf"{NOUN}|увімкн|включ|відкри|показ", before, re.I))
    if name == "play_youtube" and NO_TUBE.search(asked):
        return "людина сказала НЕ YouTube"
    if tube or name == "play_film":
        if agreed or WATCH.search(asked) and not is_question(asked) or url and url in asked:
            return ""
        return "людина не просила вмикати відео. Відповідай словами; факт знайди через web_search, час і дати порахуй calculate"
    if agreed or not is_question(asked) or SHOW_SITE.search(asked):
        return ""
    return "це питання, а не прохання відкрити сайт. Відповідай словами; факт знайди через web_search"


EXPLAIN_STARTS = ("поясни", "объясни", "розкажи", "расскажи", "чому", "почему", "що таке", "что такое", "як ", "как ",
                  "порадь", "придумай", "переклади", "перефразуй")
TALK_WORDS = EXPLAIN_STARTS[:8] + ("хто так", "як працює", "напиши ", "що думаєш", "привіт", "привет", "дякую",
                                   "спасибо", "вітаю", "порадь", "придумай", "переклади")


# «напиши Саші…» is a message to a person, «напиши вірш / мені…» is a text to compose.
MESSAGE = re.compile(r"\b(напиши|напишіть|відпиши|скинь|напиши-но)\b(?!\s+(мені\b|нам\b|(\w+\s+)?(вірш|текст|код|промпт|лист|есе|"
                     r"істор|план|привітанн|резюме|статт|опис|пост|список|відповідь|функці|скрипт|пісн|казк|твір)))")


def wants_message(text: str) -> bool:
    low = " ".join((text or "").lower().split())
    return bool(MESSAGE.search(low)) and not low.startswith(EXPLAIN_STARTS)


def wants_booking(text: str) -> bool:
    low = (text or "").lower()
    return wants_tickets(low) or any(w in low for w in ("заброн", "бронюв", "зарезерв", "забронир", "столик", "reserve", "book a", "запиши мене",
                                  "запиши нас", "стрижк", "манікюр", "запис до ", "запис на ", "записатись", "записатися"))


def wants_tickets(text: str) -> bool:
    return bool(re.search(r"квит(ок|к)|білет|\bсеанс", (text or "").lower())) and not re.search(r"скільки|квитанц", (text or "").lower())


def wants_inbox(text: str) -> bool:
    """«перевір мої повідомлення», «хто мені писав»."""
    return bool(re.search(r"(перевір|переглянь|подивись|глянь|прочитай|звіт|що там)\b.{0,30}(повідомлен|дірект|директ|чати|в лічці)|"
                          r"хто (мені |там )?(писав|написав)|непрочитан", (text or "").lower()))


def wants_leads(text: str) -> bool:
    low = (text or "").lower()
    return bool(re.search(r"знайд|пошука|найди|збери|шука", low)) and any(w in low for w in ("клієнт", "клиент", "лідів", "ліди", "google карт", "гугл карт", "google maps"))


# «Покажи, куди натиснути»: words alone are not an answer, the place itself has to be shown.
_PRESS = r"(?:(?:на)?тис(?:ка|ну|н)\w*|тиц\w*|тикн\w*|тика\w*|клац\w*|клік\w*|нажим\w*|нажат\w*|нажа\w*)"
_PART = r"(?:кноп\w*|налаштуван\w*|настройк\w*|меню|вкладк\w*|іконк\w*|значок|значк\w*|пункт\w*|перемикач\w*|повзун\w*|галочк\w*)"
SHOWING = re.compile(rf"\b(?:куди|куда|що|шо|яку|яка|який|де)\b[^.?!\n]{{0,40}}?\b{_PRESS}"
                     rf"|\bде\b[^.?!\n]{{0,30}}?\b{_PART}"
                     rf"|\b(?:покаж\w*|обведи|познач|відміть|підкажи)\b[^.?!\n]{{0,60}}?\b(?:куди|куда|{_PART})"
                     r"|\b(?:покаж\w*|обведи|познач|відміть)\b[^.?!\n]{0,40}?\bна (?:цьому |цій |цих |моєму |моїх )?(?:фото|фотці|скріні|скрині|скріншоті|картинці|зображенні|екрані)\b"
                     r"|\b(?:покаж\w*|обведи|познач|відміть) (?:мені |тут )*де (?:тут|це|воно|він|вона|вони|саме)\b")
# «як увімкнути темну тему в Дискорді»: shown when the program is there, explained in words when it is not.
HOWTO = re.compile(r"\b(?:як|де|куди|звідки)\b[^.?!\n]{0,40}?\b(?:увімкн|ввімкн|включ|вимкн|виключ|змін|поміня|налаш|настро|знайти|зайти|відкри|постави|прибра|"
                   r"дода|встанов|завантаж|підключ|під'єдна|збере|вийти|створи|вставити|виділи|скину|оновити)\w*", re.I)
ON_SCREEN = re.compile(r"\b(?:тут|цьому вікні|цій програмі|програм|додат|застосун|сайт|вкладк|браузер|налаштуван|меню|тем[ауи]\b|фон\b|звук|гучн|мікрофон|сповіщен|акаунт|"
                       r"профіл|парол|мов[ауи]\b|шрифт|wi-?fi|вайфай|bluetooth|блютуз|windows|віндовс|chrome|хром|дискорд|discord|телеграм|telegram|steam|стім|"
                       r"ютуб|youtube|excel|word|фотошоп|photoshop|obs|figma)", re.I)


def wants_showing(text: str) -> bool:
    """«куди тут натиснути», «покажи на фото», «де ця кнопка»: the person asks to see the place."""
    return bool(SHOWING.search(" ".join((text or "").lower().split())))


def wants_howto(text: str) -> bool:
    """How to do something in a program: a picture helps, but only when that program is on the screen."""
    low = " ".join((text or "").lower().replace("’", "'").split())
    return bool(HOWTO.search(low) and ON_SCREEN.search(low))


CONFIRM = re.compile(r"(ок(ей|і)?|так|ага|угу|добре|давай|го|погнали|да|yes|ok|роби|зроби|продовжуй|продовж|далі|спробуй( ще| ще раз| зробити.*)?|"
                     r"ще раз|і що|ну що|ну як|готово|зробив|зробила|зайшов|увійшов)( ?(ок|давай|роби|далі|будь ласка))*")


def is_followup(text: str, history: list[dict[str, Any]]) -> bool:
    """A short reply inside a task («ок?», «давай», «ні, в дискорд»): it continues what was asked before."""
    low = re.sub(r"[?!.,…]+", " ", (text or "").lower())
    low = " ".join(low.split())
    if not low or not any(m["role"] == "user" for m in history):
        return False
    if CONFIRM.fullmatch(low):
        return True
    if len(low.split()) > 14 or low.startswith(EXPLAIN_STARTS):
        return False
    for m in reversed(history):  # an answer to the agent's own question
        if m["role"] == "assistant":
            return (m.get("text") or "").rstrip().endswith("?")
        if m["role"] == "user":
            break
    return False


def said(message: dict[str, Any]) -> str:
    """The person's own words, without the notes the core adds after them."""
    return str(message.get("text") or "").split("\n[", 1)[0]


def goal_of(text: str, history: list[dict[str, Any]]) -> str:
    """The request a follow-up belongs to, together with the follow-up."""
    if not is_followup(text, history):
        return text
    back = []
    for m in reversed(history):
        if m["role"] == "user" and not m.get("auto"):
            back.append(said(m))
            if len(back) >= 3 or not CONFIRM.fullmatch(" ".join(re.sub(r"[?!.,…]+", " ", back[-1].lower()).split())):
                break
    return "\n".join([*reversed(back), text])


def wants_action(text: str) -> bool:
    """The person asks to do something, so an answer in words only is not an answer."""
    low = " ".join((text or "").lower().split())
    if is_talk(text):
        return False
    return any(w in low for w in ACTION_WORDS) or wants_message(low) or wants_booking(low) or wants_inbox(low)


# Facts that change: the model's memory is out of date, so the internet is asked first.
FRESH = re.compile(r"найновіш|найсвіжіш|найкрутіш|найпотужніш|найкращ\w* \w*\s?(модел|нейромереж|телефон|ноутбук|відеокарт|"
                   r"процесор|ресторан|кафе|заклад|фільм)|останн\w+ (версі|модел|новин|оновлен)|нов(а|у|і|ий) (версі|модел)|"
                   r"\bновини|що нового|актуальн|на (зараз|сьогодні|даний момент)|(хто|яка|який|яке|які|скільки)\b.{0,40}\bзараз|"
                   r"курс (долар|євро|валют|біткоїн|крипт)|скільки коштує|\bціна\b|\bпогод|хто (переміг|виграв)|коли вийде|"
                   r"вийшл?[аи]?\b|ресторан|latest|newest|самая (новая|крутая|лучшая)")
LOCAL_SUBJECT = ("файл", "папк", "вікн", "екран", "на комп", "на пк", "нотатк", "батаре", "встановлен", "у мене", "в мене")
OWN_DAY = re.compile(r"\b(план|розклад|графік|брифінг|справ[аиу]?\b|задач|мій день|тренуван|режим)")  # the person's day is not on the internet


def needs_fresh(text: str) -> bool:
    low = " ".join((text or "").lower().split())
    if any(w in low for w in LOCAL_SUBJECT) or low.startswith(("відкрий", "запусти", "увімкни", "вмикай", "включи",
                                                               "закрий", "згорни", "постав", "нагадай", "зміни", "поміняй")):
        return False
    if OWN_DAY.search(low):  # «план на сьогодні»; «тарифні плани, найновіші ціни» still needs the internet
        low = re.sub(r"на (зараз|сьогодні|даний момент)", "", low)
    return bool(FRESH.search(low))


GREETING = re.compile(r"(привіт\w*|прівєт\w*|прив|хай|ку|здоров\w*|вітаю|салют|добр(ий|ого|ої) (день|дня|вечір|вечора|ранок|ранку|ночі)|"
                      r"дякую|дяка|спасибі|сенкс|сенкью|thanks|пасіб\w*|як ти|як справи|як сам|бувай|па|надобраніч)( [\w'’ʼ]+){0,2}")


def is_greeting(text: str) -> bool:
    """«привіт фраєр», «дякую»: never a reason to do anything on the PC."""
    low = " ".join(re.sub(r"[^\w'’ʼ ]+", " ", (text or "").lower()).split())
    low = re.sub(r"^(скайнет|skynet|скай) ", "", low)
    return bool(GREETING.fullmatch(low)) and not any(w in low for w in ACTION_WORDS + SCREEN_WORDS)


def is_morning(text: str) -> bool:
    """«доброго ранку» is also «що в мене сьогодні»."""
    return bool(re.search(r"\bдобр(?:ий|ого|ої) ран", (text or "").lower()))


CORRECTION = re.compile(r"^(ні[,! ]|не те\b|не так\b|не той\b|не ту\b|неправильно|ти не |я ж |я ж таки|я просив|я казав|я тобі казав|знову не|це не те)", re.I)


def is_correction(text: str) -> bool:
    """«ні, не той файл», «я ж казав SoundCloud»: the last thing was done wrong."""
    t = " ".join((text or "").lower().split())
    return 6 < len(t) < 300 and bool(CORRECTION.match(t))


LATER = re.compile(r"\b(?:а )?через (пів ?хвилини|хвилину|годину|(\d{1,4}) ?(секунд\w*|сек|с|хвилин\w*|хв|годин\w*|год))(?![\w'])[ ,]*", re.I)
MAX_WAIT = 4 * 3600


def delayed(text: str) -> tuple[int, str, str]:
    """«запусти через 20 секунд хром» -> (20, "20 секунд", "запусти хром"). A reminder or a question is left alone."""
    m = LATER.search(text or "")
    low = (text or "").lower()
    if not m or low.rstrip().endswith("?") or re.search(r"нагада|таймер|будильник|напомни", low):
        return 0, "", text
    if not any(w in low for w in ACTION_WORDS + ("згорни", "перемотай", "зупини", "постав")):
        return 0, "", text
    if re.search(rf"{LATER.pattern}", low[:m.start()]) or low[:m.start()].count(" і ") or "," in low[:m.start()]:
        return 0, "", text  # «відкрий X, а через хвилину закрий»: a wait in the middle is the model's plan
    word = m.group(1).lower()
    if m.group(2):
        unit = m.group(3).lower()
        seconds = int(m.group(2)) * (3600 if unit.startswith("год") else 60 if unit.startswith(("хв", "хвил")) else 1)
    else:
        seconds = 30 if word.startswith("пів") else 60 if word.startswith("хв") else 3600
    rest = " ".join((text[:m.start()] + " " + text[m.end():]).split()).strip(" ,")
    return (seconds, word, rest) if 0 < seconds <= MAX_WAIT and rest else (0, "", text)


def is_talk(text: str) -> bool:
    """A question, an explanation or a text to write: answered in words, without looking at the screen."""
    low = " ".join((text or "").lower().split())
    for wake in ("скайнет", "skynet", "скай"):
        low = low.removeprefix(wake).lstrip(" ,!.:-")
    if any(w in low for w in SCREEN_WORDS) or wants_message(low):
        return False
    if "промпт" in low or "prompt" in low:
        return not any(w in low for w in ("відкрий", "запусти", "встав", "надрукуй", "у файл", "в файл", "збережи"))
    if low.startswith(EXPLAIN_STARTS):
        return True
    if any(w in low for w in ACTION_WORDS):
        return False
    return low.endswith("?") or any(w in low for w in TALK_WORDS)


def needs_screen(text: str, history: list[dict[str, Any]]) -> bool:
    """The request names the screen, or is a short follow-up («далі») to a turn that worked with it."""
    low = (text or "").lower()
    if any(w in low for w in SCREEN_WORDS) or wants_message(low):
        return True
    if len(low) > 40:
        return False
    for m in reversed(history):
        if m["role"] == "user":
            break
        if m["role"] == "assistant" and any(c["name"] in SCREEN_TOOLS for c in m.get("calls", [])):
            return True
    return False


def classify(name: str, out: Any) -> str:
    """success | refused | error | unknown (it may or may not have happened)."""
    s = out.get("text", "") if isinstance(out, dict) else str(out)
    changes = name not in READONLY
    if s.startswith(("людина не дозволила", "НЕ виконано")):
        return "refused"
    if s.startswith(("помилка", "немає інструмента")):
        # a tool that ran out of time (or was stopped) keeps running in its thread: its effect is not known
        return "unknown" if changes and s.startswith(("помилка: не встиг", "помилка: зупинено")) else "error"
    if name == "run_command":
        if s.startswith("зупинив"):
            return "unknown"
        if "(помилка)" in s[:40]:
            return "error"
    if changes and ("вікна ще не видно" in s or "не підтверджено" in s or "не перевірено" in s):
        return "unknown"
    return "success"


def sends(name: str, args: dict[str, Any], always: bool) -> bool:
    """Money, sending, deleting: must never happen twice."""
    return bool(always
                or (name == "press_keys" and "enter" in str(args.get("keys", "")).lower().split("+"))
                or (name in ("type_here", "type_text") and args.get("enter"))
                or (name == "browser_type" and args.get("submit")))


# Tools whose own words are a full answer to a plain request: «гучність 40%», «відкрито: Telegram».
FINAL = {"open_app", "close_app", "set_volume", "volume_by", "media_key", "set_brightness", "brightness_by", "window", "open_url", "open_path", "open_settings", "lock_pc", "music",
         "app_mode", "app_control", "app_settings", "alarm", "set_reminder", "exit_fullscreen", "save_screenshot", "play_youtube", "play_film", "video_fullscreen", "video_seek"}
# together with the action the person wants to be told something, or the task goes on after it
MORE = re.compile(r"\?|\b(?:скажи|розкажи|поясни|порадь|що|як|чи|скільки|чому|де|потім|після|далі|якщо|коли|щоб|знайди|пошукай|напиши|набери|введи|надрукуй|натисни|клікни|"
                  r"перевір|прочитай|подивись|глянь|зроби так|запам\S*ятай|купи|замов|кожн\w*|весь|всі|усі)\b", re.I)
VERB = re.compile(r"\b(?:відкр|запуст|увімкн|ввімкн|вмик|включ|вруб|вимкн|виключ|закр|згорн|розгорн|постав|зроб|зміни|нагад|заблок|перемкн|перемот|зупин|прибер|покаж|переключ|продовж|налашт|додай|склад|створ|збереж|перейд|зайд)\w*", re.I)


def single(asked: str) -> bool:
    """One wish in one breath: nothing to say, nothing to do after it."""
    return len(asked.split()) <= 14 and not MORE.search(asked) and len(VERB.findall(asked)) == 1


def enough(asked: str, calls: list[dict[str, Any]], results: list[dict[str, Any]]) -> str:
    """The answer when the direct call has already done all that was asked, else "". The model is not asked again only to
    say «готово»: that second question takes as long as the first."""
    if not calls or len(calls) != len(results) or any(c["name"] not in FINAL for c in calls):
        return ""
    if len(asked.split()) > 14 or MORE.search(asked) or len(VERB.findall(asked)) > len(calls) or re.search(r"\w,? (?:і|й|та) \w", asked) and len(calls) < 2:
        return ""
    said = []
    for r in results:
        out = r.get("output")
        if not isinstance(out, str) or r.get("image") or classify(r["name"], out) != "success" or re.search(r"\b(?:не|але|немає|нічого)\b", out, re.I) or "\n" in out or len(out) > 220:
            return ""
        said.append(re.sub(r"\s*\((?:вікно|№)[^)]*\)", "", out).strip(" ."))
    text = "; ".join(dict.fromkeys(said))
    return text[:1].upper() + text[1:] + "."


# reading several things at once is safe: none of them changes anything or asks the person
TOGETHER = {"web_search", "fetch_page", "weather", "currency_rate", "calculate", "find_files", "read_file", "file_info", "list_folder", "memory_search", "system_info"}


# a step the rules held back because nobody asked for it: nothing failed for the person, only the model needs to know
NOT_ASKED = re.compile(r"помилка: (?:людина не просила|людина сказала НЕ|це питання, а не прохання)")


class RunState:
    """Goal, last action and its result, plus the counters that end a run."""

    def __init__(self, goal: str = ""):
        self.goal = goal
        self.action = ""
        self.result = ""
        self.status = ""
        self.done: list[str] = []          # changing tools that reported success
        self.unknown: dict[str, str] = {}  # signature -> description of a result nobody confirmed
        self.changes = 0
        self.failed_in_row = 0
        self.failures = 0
        self.blocks_in_row = 0
        self.plan: list[dict[str, Any]] = []
        self._calls: dict[str, dict[str, Any]] = {}

    def blocked(self, sig: str, name: str, outward: bool) -> str:
        """Why this exact call must not run again ("" = it may). The model gets the reason and must choose another way."""
        rec = self._calls.get(sig)
        if not rec or name == "screenshot":  # screenshots have their own limit in the agent
            return ""
        if rec["status"] == "unknown" or (outward and rec["status"] == "success"):
            return f"Не повторюю дію «{name}»: вона вже могла відбутися."
        if self.changes != rec["changes"]:
            return ""  # something else changed since: the same call may give another result now
        if rec["status"] in ("error", "refused"):
            return f"«{name}» з тими самими аргументами вже не вдалося, нічого не змінилось. {rec['result']}"
        if rec["count"] >= 2:
            return f"«{name}» двічі дав той самий результат, далі повторювати немає сенсу."
        return ""

    def record(self, sig: str, name: str, status: str, result: str) -> None:
        self.action, self.status, self.result = name, status, result[:200]
        self.blocks_in_row = 0
        old = self._calls.get(sig)
        same = bool(old) and old["changes"] == self.changes
        if name not in READONLY and status in ("success", "unknown"):
            self.changes += 1
        self._calls[sig] = {"status": status, "result": result[:200], "changes": self.changes,
                            "count": old["count"] + 1 if old and same else 1}
        if status == "success":
            self.unknown.pop(sig, None)
            if name in ("screenshot", "ui_elements", "browser_read", "list_windows", "wait"):
                self.unknown.clear()  # the model has seen the state after the doubtful step
            if name not in READONLY:
                self.done.append(name)
            if name not in LOOKING:
                self.failed_in_row = 0
        elif status == "unknown":
            self.unknown[sig] = f"{name}: {result[:120]}"
        else:
            self.failed_in_row += 1
            self.failures += 1

    def too_many_failures(self) -> str:
        """The model may try other ways for long, but not for ever: every try costs money."""
        if self.failed_in_row >= FAILS_IN_ROW or self.failures >= FAILS_TOTAL:
            return f"Зупинився: перепробував різні способи, не вдається. Останнє: {self.action}: {self.result}"
        return ""

    def warning(self) -> str:
        """What must be said next to the answer, whatever the model claims."""
        if self.unknown:
            return "⚠ Результат не підтверджено: " + "; ".join(self.unknown.values())
        if self.status in ("error", "refused") and not NOT_ASKED.match(self.result):
            return f"⚠ Останній крок не вдався: {self.action}: {self.result}"
        return ""

    def dump(self) -> dict[str, Any]:
        return {"plan": self.plan, "goal": self.goal[:500], "last_action": self.action, "result": self.result, "status": self.status}
