"""Full-name policy shared by registration and profile updates."""

import unicodedata
import regex


# Same intersection as JS: /\p{Letter}/u && /\p{Script=Latin}/u.
_LATIN_LETTER = regex.compile(r"(?=\p{Letter})\p{Script=Latin}")


def normalize_full_name(value: str) -> str:
    return unicodedata.normalize("NFC", value).strip(" ")


def full_name_error(value: str) -> str | None:
    name = normalize_full_name(value)
    if not name.strip():
        return "Full name cannot be empty."
    after_letter = False
    has_letter = False
    for char in name:
        if _LATIN_LETTER.fullmatch(char):
            after_letter = True
            has_letter = True
        elif after_letter and "\u0300" <= char <= "\u036f":
            pass
        elif char in " '-’":
            after_letter = False
        else:
            return "Full name can only contain Latin letters, spaces, apostrophes or hyphens."
    if not has_letter:
        return "Full name must contain at least one Latin letter."
    if len(name) < 8:
        return "Full name must be at least 8 characters long."
    if len(name) > 50:
        return "Full name must be at most 50 characters long."
    return None
