"""Writes `database.rules.json`: the only guard of the Firebase base, checked by Google on every read and write.

Who is who. A person is a Firebase user with a password or Google (`$p`, also the account id). Every device is a Firebase
user of its own (anonymous sign-in). The password alone opens nothing but a request to be let in; the data belongs to the
devices in the three slots. Run `python deploy/firebase/rules.py` after a change; `tests/test_fire.py` compares the two.
"""

from __future__ import annotations

import json
from pathlib import Path

LIMIT = 20_000_000  # bytes of one account; `info/limit` set by hand in the console replaces it
STR = "newData.isString() && newData.val().length <= {}"


def slots(p: str) -> str:
    return "(" + " || ".join(f"root.child('a/' + {p} + '/devices/{n}/uid').val() === auth.uid" for n in (1, 2, 3)) + ")"


def trusted(p: str) -> str:
    return f"(auth != null && root.child('a/' + {p} + '/info/frozen').val() !== true && {slots(p)})"


def build() -> dict:
    T, PERSON = trusted("$p"), "(auth != null && auth.uid === $p)"
    # a new account: the address is confirmed and there is nothing under this id yet
    NEW = f"({PERSON} && auth.token.email_verified === true && !root.child('a/' + $p + '/created').exists())"
    was = "root.child('a/' + $p + '/{}')".format
    # one item per write, and the counters have to agree with it: so the quota and the order of changes cannot be cheated
    REV, USED = f"({was('live/rev')}.isNumber() ? {was('live/rev')}.val() : 0)", f"({was('used')}.isNumber() ? {was('used')}.val() : 0)"
    TOP = f"({was('info/limit')}.isNumber() ? {was('info/limit')}.val() : {LIMIT})"

    def size(k: str) -> str:
        old = f"root.child('a/' + $p + '/items/' + {k} + '/size')"
        return f"({old}.isNumber() ? {old}.val() : 0)"

    text = lambda n: STR.format(n)  # noqa: E731
    no = {".validate": False}
    account = {
        ".write": f"!newData.exists() && {T}",
        "created": {".read": f"{PERSON} || {T}", ".write": NEW,
                    ".validate": "newData.val() === now && newData.parent().hasChildren(['pub', 'live', 'card', 'recovery']) && newData.parent().child('devices/1/uid').isString()"},
        # plan, until, limit, frozen: only by hand in the Firebase console
        "info": {".read": f"{PERSON} || (auth != null && {slots('$p')})"},
        "pub": {".read": PERSON, ".write": NEW, ".validate": text(200)},
        "card": {".read": T, ".write": f"{T} || {NEW}", ".validate": text(1000)},
        "profile": {".read": T, ".write": f"{T} || {NEW}", ".validate": text(4_500_000)},
        "log": {".read": T, ".write": f"{T} || {NEW}", ".validate": text(30_000)},
        "devices": {
            ".read": f"{PERSON} || {T}",
            "$slot": {
                ".write": f"{T} || {NEW} || ({PERSON} && newData.exists() && {was('info/frozen')}.val() !== true && ("
                          "root.child('a/' + $p + '/known/' + newData.child('uid').val()).val() === true || "
                          "(newData.child('via').isString() && root.child('a/' + $p + '/recovery/' + newData.child('via').val()).exists() "
                          "&& !newData.parent().parent().child('recovery/' + newData.child('via').val()).exists())))",
                ".validate": "$slot.matches(/^[123]$/) && newData.hasChildren(['uid', 'name', 'kind', 'at'])",
                "uid": {".validate": "newData.isString() && newData.val().matches(/^[A-Za-z0-9]{6,128}$/)"},
                "name": {".validate": text(600)},
                "kind": {".validate": "newData.isString() && newData.val().matches(/^(pc|laptop|phone|web)$/)"},
                "at": {".validate": "newData.isNumber() && newData.val() <= now"},
                "via": {".validate": "newData.isString() && newData.val().matches(/^[0-9a-f]{32}$/)"},
                "$other": no,
            },
        },
        "seen": {".read": T, "$slot": {".write": f"{T} && (!newData.exists() || ($slot.matches(/^[123]$/) && newData.val() === now))"}},
        # devices that may come back with the password alone after «Вийти»
        "known": {".read": T, "$uid": {".write": f"{T} || {NEW}", ".validate": "newData.val() === true"}},
        # the account key, closed with a recovery code; its name is made from the same code, so without the code it is not found
        "recovery": {".read": T, "$h": {".read": PERSON, ".write": f"{T} || {NEW} || ({PERSON} && !newData.exists())",
                                        ".validate": "$h.matches(/^[0-9a-f]{32}$/) && " + text(400)}},
        # not more than 12 requests in 15 minutes and not more often than once in 2 seconds
        "gate": {".read": PERSON, ".write": f"{PERSON} && {was('created')}.exists() && newData.exists()",
                 ".validate": "newData.child('at').val() === now && (!data.exists() || data.child('at').val() < now - 2000) && ("
                              "((!data.exists() || data.child('since').val() < now - 900000) && newData.child('since').val() === now && newData.child('n').val() === 1)"
                              " || (data.exists() && newData.child('since').val() === data.child('since').val() && newData.child('n').val() === data.child('n').val() + 1 && newData.child('n').val() <= 12))"},
        "live": {  # what a signed-in device listens to: one connection
            ".read": T,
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
        "burned": {".read": T, "$step": {".write": f"{T} && (!data.exists() ? newData.val() === now : (!newData.exists() && data.val() < now - 300000))"}},
        "used": {".read": T, ".write": f"{T} && newData.exists()", ".validate": f"newData.parent().child('live/rev').val() === {REV} + 1 && newData.val() === {USED} + newData.parent().child('items/' + newData.parent().child('last').val() + '/size').val() - "
                                                        + size("newData.parent().child('last').val()")},
        "last": {".write": f"{T} && newData.isString()", ".validate": "newData.val().matches(/^[0-9a-f]{40}$/) && newData.parent().child('items/' + newData.val()).exists()"},
        "items": {
            ".read": T, ".indexOn": "rev",
            "$k": {".write": f"{T} && newData.exists()",
                   ".validate": "newData.hasChildren(['rev', 'size', 'd']) && newData.parent().parent().child('last').val() === $k"
                                f" && newData.parent().parent().child('live/rev').val() === {REV} + 1 && newData.child('rev').val() === {REV} + 1"
                                f" && newData.parent().parent().child('used').val() === {USED} + newData.child('size').val() - {size('$k')}"
                                f" && newData.parent().parent().child('used').val() <= {TOP}",
                   "rev": {".validate": "newData.isNumber()"}, "size": {".validate": "newData.isNumber()"},
                   "d": {".validate": text(5_500_000) + " && newData.val().length === newData.parent().child('size').val()"}, "$other": no},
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
    return {"rules": {".read": False, ".write": False, "a": {"$p": account}, "invites": {"$h": invite}}}


def render() -> str:
    return json.dumps(build(), ensure_ascii=False, indent=1) + "\n"


if __name__ == "__main__":
    Path(__file__).with_name("database.rules.json").write_text(render(), encoding="utf-8")
