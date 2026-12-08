"""Words and patterns shared by the browser and the desktop tools."""

from __future__ import annotations

import re

# Button or link texts that pay, book, sign up or send something. Checked on the element's label.
SENSITIVE_WORDS = re.compile(
    r"оплат|сплат|купи|придба|замов|оформ|бронюв|заброн|підтверд|записат|запиши|надісл|відправ|переказ|"
    r"оплат|купить|заказ|отправ|записать|подтверд|перевод|"
    r"\bpay\b|payment|\bbuy\b|purchase|checkout|check out|place order|order now|\bbook\b|booking|reserve|"
    r"\bconfirm\b|\bsubmit\b|\bsend\b|subscribe|sign up|donate|transfer",
    re.IGNORECASE,
)
# Fields Skynet never fills: the person types these themselves.
SECRET_FIELD = re.compile(
    r"card|cc-|\bcc\b|cvv|cvc|csc|security.?code|номер.?карт|картк|карты|термін дії|срок действ|expir|\bexp\b|exp-|"
    r"password|passwd|пароль|\bpin\b|otp|one-time|sms|смс|код підтвердж|код подтвержд|iban",
    re.IGNORECASE,
)

# Irreversible or access-widening buttons in any app: deleting, cancelling subscriptions, granting access.
DESTRUCTIVE_WORDS = re.compile(
    r"видал|стерт|очист(?:ити|ка)|скасува\w* підпис|відмов\w* від підпис|надати доступ|дозвол(?:ити|яю)|"
    r"удалить|отменить подпис|разрешить|"
    r"\bdelete\b|\bremove\b|\berase\b|unsubscribe|cancel (?:my )?subscription|\bgrant\b|allow access|\bformat\b",
    re.IGNORECASE,
)


def consequence_reason(label: str) -> str | None:
    """Why a click on a control with this label must ask first, or None if it is harmless."""
    if SENSITIVE_WORDS.search(label):
        return f"«{label}» може оплатити, забронювати чи відправити"
    if DESTRUCTIVE_WORDS.search(label):
        return f"«{label}» може видалити дані, скасувати підписку або розширити доступ"
    return None
