"""Writes `database.rules.json`: the only guard of the Firebase base, checked by Google on every read and write.

Who is who. A person is a Firebase user with a password or Google (`$p`, also the account id). Every device is a Firebase
user of its own (anonymous sign-in). While an account has a device, the password alone opens nothing but a request to be let
in; the data belongs to the devices in the three slots. With no device left there is nobody to ask, and the password is enough;
with a single one, perhaps lost, the password and a letter to the person's address are. Run `python deploy/firebase/rules.py` after a change; `tests/test_fire.py` compares the two.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

LIMIT = 20_000_000  # bytes of one account; `info/limit` set by hand in the console replaces it
STR = "newData.val().length <= {}"  # anything but a text has no length, and that is a refusal


def slots(p: str) -> str:
    return "(" + " || ".join(f"root.child('a/' + {p} + '/devices/{n}/uid').val() === auth.uid" for n in (1, 2, 3)) + ")"


def trusted(p: str) -> str:
    return f"(auth != null && root.child('a/' + {p} + '/info/frozen').val() !== true && {slots(p)})"


# the person who runs the service: `admins/<their account id>: true`, added by hand in the console
BOSS = "(auth != null && root.child('admins/' + auth.uid).val() === true)"


def pro(p: str) -> str:
    """The «Про» tariff is on: one device, no sync, no phone control. The date may be in seconds or milliseconds."""
    plan, until = f"root.child('a/' + {p} + '/info/plan').val()", f"root.child('a/' + {p} + '/info/until').val()"
    return f"({plan} === 'Про' && (({until} > now) || ({until} < 100000000000 && {until} * 1000 > now)))"


def build() -> dict:
    T, PERSON = trusted("$p"), "(auth != null && auth.uid === $p)"
    # a new account: there is nothing under this id yet
    NEW = f"({PERSON} && !root.child('a/' + $p + '/created').exists())"
    was = "root.child('a/' + $p + '/{}')".format
    ALONE = f"({PERSON} && !{was('devices')}.exists() && {was('info/frozen')}.val() !== true)"  # every device has left
    two = " || ".join(f"({was(f'devices/{x}')}.exists() && {was(f'devices/{y}')}.exists())" for x, y in ((1, 2), (1, 3), (2, 3)))
    LETTER = f"({PERSON} && auth.token.email_verified === true && {was('info/frozen')}.val() !== true && !({two}))"  # one device at most, and the address is theirs
    # one item per write, and the counters have to agree with it: so the quota and the order of changes cannot be cheated
    REV, USED = f"({was('live/rev')}.isNumber() ? {was('live/rev')}.val() : 0)", f"({was('used')}.isNumber() ? {was('used')}.val() : 0)"
    TOP = f"({was('info/limit')}.isNumber() ? {was('info/limit')}.val() : {LIMIT})"

    def size(k: str) -> str:
        old = f"root.child('a/' + $p + '/items/' + {k} + '/size')"
        return f"({old}.isNumber() ? {old}.val() : 0)"

    text = lambda n: STR.format(n)  # noqa: E731
    no = {".validate": False}
    PRO = pro("$p")
    OWNER = f"(root.child('admins/' + $p).val() === true && {slots('$p')})"  # an admin's own device, to try the tariffs
    empty = " && ".join(f"!{was(f'devices/{x}')}.exists()" for x in (1, 2, 3))
    account = {
        ".read": T, ".write": f"!newData.exists() && ({T} || {ALONE} || {LETTER})",  # below only what the person themselves may read, or a frozen device
        "created": {".read": PERSON, ".write": NEW,
                    ".validate": "newData.val() === now && newData.parent().hasChildren(['pub', 'live', 'card', 'recovery']) && newData.parent().child('devices/1/uid').isString()"},
        # plan, until, limit, frozen: written by the console, by the service's admin, or by an admin for their own account
        "info": {".read": f"{PERSON} || (auth != null && {slots('$p')}) || {BOSS}", ".write": f"{BOSS} || {OWNER}",
                 "plan": {".validate": "newData.isString() && newData.val().length <= 30"}, "until": {".validate": "newData.isNumber()"},
                 "frozen": {".validate": "newData.isBoolean()"}, "limit": {".validate": "newData.isNumber()"}, "$other": no},
        "pub": {".read": PERSON, ".write": NEW, ".validate": text(200)},
        "card": {".write": f"{T} || {NEW}", ".validate": text(1000)},
        "profile": {".write": f"{T} || {NEW}", ".validate": text(4_500_000)},
        "log": {".write": f"{T} || {NEW}", ".validate": text(30_000)},
        "devices": {
            ".read": f"{PERSON} || {BOSS}",
            "$slot": {
                ".write": f"({BOSS} && !newData.exists()) || {T} || {NEW} || (({ALONE} || {LETTER}) && newData.exists() && {was('pass')}.exists()) || ({PERSON} && newData.exists() && {was('info/frozen')}.val() !== true && ("
                          "root.child('a/' + $p + '/known/' + newData.child('uid').val()).val() === true || "
                          "(newData.child('via').isString() && root.child('a/' + $p + '/recovery/' + newData.child('via').val()).exists() "
                          "&& !newData.parent().parent().child('recovery/' + newData.child('via').val()).exists())))",
                ".validate": f"$slot.matches(/^[123]$/) && newData.hasChildren(['uid', 'name', 'kind', 'at']) && (!{PRO} || data.exists() || ({empty}))",
                "uid": {".validate": "newData.isString() && newData.val().matches(/^[A-Za-z0-9]{6,128}$/)"},
                "name": {".validate": text(600)},
                "kind": {".validate": "newData.isString() && newData.val().matches(/^(pc|laptop|phone|web)$/)"},
                "at": {".validate": "newData.isNumber() && newData.val() <= now"},
                "via": {".validate": "newData.isString() && newData.val().matches(/^[0-9a-f]{32}$/)"},
                "$other": no,
            },
        },
        "seen": {".read": BOSS, "$slot": {".write": f"{T} && (!newData.exists() || ($slot.matches(/^[123]$/) && newData.val() === now))"}},
        # devices that may come back with the password alone after «Вийти»
        "known": {"$uid": {".write": f"{T} || {NEW}", ".validate": "newData.val() === true"}},
        # the account key, closed with a recovery code; its name is made from the same code, so without the code it is not found
        "recovery": {"$h": {".read": PERSON, ".write": f"{T} || {NEW} || ({PERSON} && !newData.exists())",
                                        ".validate": "$h.matches(/^[0-9a-f]{32}$/) && " + text(400)}},
        # the account key, closed with the password: for the case when no device is left in the account, or the only one is lost
        "pass": {".read": f"{ALONE} || {LETTER}", ".write": T, ".validate": text(400)},
        # not more than 12 requests in 15 minutes and not more often than once in 2 seconds
        "gate": {".read": PERSON, ".write": f"{PERSON} && {was('created')}.exists() && newData.exists()",
                 ".validate": "newData.child('at').val() === now && (!data.exists() || data.child('at').val() < now - 2000) && ("
                              "((!data.exists() || data.child('since').val() < now - 900000) && newData.child('since').val() === now && newData.child('n').val() === 1)"
                              " || (data.exists() && newData.child('since').val() === data.child('since').val() && newData.child('n').val() === data.child('n').val() + 1 && newData.child('n').val() <= 12))"},
        "live": {  # what a signed-in device listens to: one connection
            "secret": {".write": f"{T} || {NEW}", ".validate": text(2000)},  # of the Defense codes; new after a device is removed
            "rev": {".write": f"{T} && newData.exists()", ".validate": f"newData.val() === {REV} + 1"},
            "ask": {".write": f"({T} && !newData.exists()) || ({PERSON} && (!newData.exists() || newData.parent().parent().child('gate/at').val() === now))",
                    ".validate": "newData.hasChildren(['id', 'uid', 'pub', 'box', 'at'])",
                    "id": {".validate": text(40)}, "uid": {".validate": text(128)}, "pub": {".validate": text(200)},
                    "box": {".validate": text(2000)}, "at": {".validate": "newData.val() === now"}, "$other": no},
            "$other": no,
        },
        "answer": {".read": PERSON, ".write": f"({T} && newData.child('id').val() === {was('live/ask/id')}.val() && !newData.parent().child('live/ask').exists())"
                                              f" || (({T} || {PERSON}) && !newData.exists())",
                   ".validate": "newData.hasChildren(['id'])", "id": {".validate": text(40)}, "box": {".validate": text(2000)}, "no": {".validate": text(40)}, "$other": no},
        "burned": {"$step": {".write": f"{T} && (!data.exists() ? newData.val() === now : (!newData.exists() && data.val() < now - 300000))"}},
        "used": {".write": f"{T} && newData.exists()", ".validate": f"newData.parent().child('live/rev').val() === {REV} + 1 && newData.val() === {USED} + newData.parent().child('items/' + newData.parent().child('last').val() + '/size').val() - "
                                                        + size("newData.parent().child('last').val()")},
        "last": {".write": f"{T} && newData.isString()", ".validate": "newData.val().matches(/^[0-9a-f]{40}$/) && newData.parent().child('items/' + newData.val()).exists()"},
        "items": {
            ".indexOn": "rev",
            "$k": {".write": f"{T} && newData.exists() && !{PRO}",
                   ".validate": "newData.hasChildren(['rev', 'size', 'd']) && newData.parent().parent().child('last').val() === $k"
                                f" && newData.parent().parent().child('live/rev').val() === {REV} + 1 && newData.child('rev').val() === {REV} + 1"
                                f" && newData.parent().parent().child('used').val() === {USED} + newData.child('size').val() - {size('$k')}"
                                f" && newData.parent().parent().child('used').val() <= {TOP}",
                   "rev": {".validate": "newData.isNumber()"}, "size": {".validate": "newData.isNumber()"},
                   "d": {".validate": text(5_500_000) + " && newData.val().length === newData.parent().child('size').val()"}, "$other": no},
        },
        # the phone runs the computer: what it asks and what the computer answers, sealed with the account key. Numbered places
        # that are used again and again, so this cannot grow. Only the computer itself speaks in its own name
        "far": {
            "$pc": {
                ".write": f"{T} && (!newData.exists() || (auth.uid === $pc && !{PRO}))",
                "on": {".validate": "newData.val() === now"},
                "tip": {".validate": "newData.isNumber()"},
                "pic": {".validate": text(900_000)},
                "say": {"$n": {".validate": "$n.matches(/^[0-9]{1,2}$/) && " + text(30_000)}},
                "ask": {"$n": {".write": f"{T} && (!newData.exists() || (!data.exists() && data.parent().parent().child('on').exists() && !{PRO}))", ".validate": "$n.matches(/^[0-9]$/) && " + text(30_000)}},
                "$other": no,
            },
        },
        "$other": {".validate": False},
    }
    mine, theirs = trusted("newData.child('p').val()"), trusted("data.child('p').val()")
    host = trusted("data.parent().child('p').val()")
    invite = {  # `$h` is made from the one-time code in the QR: who does not have the code cannot name it
        ".read": "auth != null",
        ".write": f"newData.exists() ? (newData.child('p').isString() && (!data.exists() || data.child('p').val() === newData.child('p').val()) && !newData.hasChild('claim') && !newData.hasChild('answer') && {mine})"
                  f" : (data.exists() && {theirs})",
        ".validate": "$h.matches(/^[0-9a-f]{40}$/) && newData.hasChildren(['p', 'pub', 'until'])",
        "p": {".validate": text(128)}, "pub": {".validate": text(200)},
        "until": {".validate": "newData.isNumber() && newData.val() <= now + 130000"},
        "claim": {".write": "auth != null && !data.exists() && newData.child('uid').val() === auth.uid && data.parent().child('until').val() > now",
                  ".validate": "newData.hasChildren(['uid', 'pub', 'box', 'at'])", "uid": {".validate": text(128)}, "pub": {".validate": text(200)},
                  "box": {".validate": text(2000)}, "at": {".validate": "newData.val() === now"}, "$other": no},
        "answer": {".write": f"!data.exists() && data.parent().child('claim').exists() && {host}",
                   "box": {".validate": text(2000)}, "no": {".validate": text(40)}, "$other": no},
        "$other": no,
    }
    admins = {"$p": {".read": f"(auth != null && (auth.uid === $p || {slots('$p')}))"}}  # written only in the console
    # who is who, for the admin's list: the address of an account, written by itself
    who = {".read": BOSS, "$p": {".write": f"(auth != null && auth.uid === $p && newData.child('email').val() === auth.token.email) || (auth != null && {slots('$p')})",
                                 ".validate": "newData.hasChildren(['email', 'at'])", "email": {".validate": text(200)}, "at": {".validate": "newData.val() === now"}, "$other": no}}
    return {"rules": {".read": False, ".write": False, "a": {"$p": account}, "invites": {"$h": invite}, "admins": admins, "who": who}}


def tight(rule: Any) -> Any:
    """Without spaces around the signs: the console is filled in from a phone too, where a long text gets cut."""
    if isinstance(rule, dict):
        return {k: tight(v) for k, v in rule.items()}
    return re.sub(r"\s*(&&|\|\||===|!==|!=|<=|>=|[<>+?:,-])\s*", r"\1", rule) if isinstance(rule, str) else rule


def render() -> str:
    return json.dumps(tight(build()), ensure_ascii=False, indent=1) + "\n"


def lines(width: int = 100) -> str:
    """For pasting into the console from a phone: short, in lines of a sane length. The base allows a line break inside a rule."""
    text = json.dumps(tight(build()), ensure_ascii=False, separators=(",", ":"))
    out, line = [], ""
    for bit in re.split(r"(?<=&&)|(?<=\|\|)|(?<=[\"}],)(?=\")|(?<={)(?=\")", text):
        if line and len(line) + len(bit) > width:
            out.append(line)
            line = ""
        line += bit
    return "\n".join([*out, line]) + "\n"


if __name__ == "__main__":
    Path(__file__).with_name("database.rules.json").write_text(render(), encoding="utf-8")
