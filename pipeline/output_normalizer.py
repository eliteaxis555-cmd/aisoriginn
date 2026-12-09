# ==============================================================================
# pipeline/output_normalizer.py — Telugu output normalization for Cartesia TTS
#
# Rule-based Telugu text normalization before speech synthesis, following the
# token-classification / expansion approach of Sunitha & Sunitha Devi,
# "Text Normalization for Telugu Text-to-Speech Synthesis" (2013), plus the
# prosody guidance from the Telugu TTS literature:
#
#   1. SpeechChunker: buffers streamed LLM tokens and emits complete,
#      speech-safe chunks without splitting numbers, currency, ranges, or times.
#   2. OutputNormalizer: classifies and expands non-standard tokens into
#      spoken Telugu:
#        - cardinal / ordinal / decimal numbers
#        - Indian currency formats (₹50,00,000, 1.25 Cr, 50 lakhs, రూ. 500)
#        - telephone numbers (digit by digit)
#        - time of day (ఉదయం / మధ్యాహ్నం / సాయంత్రం / రాత్రి)
#        - percentages and percentage ranges
#        - units (years, months, days, sq ft, BHK)
#        - abbreviations and English loanwords -> Telugu spelling
#        - pronunciation fixes (సర్ -> సార్, యాబై -> యాభై)
#        - prosody: discourse-mark pauses and emphatic vowel lengthening
#
# Everything is deterministic string work (no extra model call), so the
# preemptive Groq flow and reply latency are untouched.
# ==============================================================================

from __future__ import annotations

import os
import re
from typing import AsyncIterable, AsyncIterator, Optional

import structlog

log = structlog.get_logger(__name__)

# ------------------------------------------------------------------------------
# Speech chunking
# ------------------------------------------------------------------------------

# Sentence-ending punctuation followed by whitespace (avoiding decimals like 1.25)
_SENTENCE_BREAK_RE = re.compile(r"(?<!\d)[.!?।](?=\s|$)|\n+")
# Clause boundary (comma/semicolon not inside a number like 1,450)
_CLAUSE_BREAK_RE = re.compile(r"(?<!\d)[,;](?=\s)")
# Anything a TTS engine can actually pronounce. Punctuation-only chunks make
# Cartesia return zero audio frames and LiveKit raises "no audio frames were
# pushed for text", which kills the turn silently.
_SPEAKABLE_RE = re.compile(r"[0-9A-Za-z\u0C00-\u0C7F]")
# Multilingual models occasionally leak Chinese/Japanese/Korean tokens into
# Telugu output ("మీరు ఏ哪个"). Cartesia would try to pronounce them.
_CJK_RE = re.compile(
    r"[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]+"
)
# Do not cut right after a number/currency: "₹1.25 Cr", "3 years లో".
_NUMBER_TAIL_RE = re.compile(r"(?:\d|₹|Rs\.?|రూ\.?)\s*$")


class SpeechChunker:
    """
    Incrementally buffers streamed LLM tokens and emits complete speech-ready chunks
    at safe sentence/clause boundaries without breaking numbers or expressions.
    """

    def __init__(self, min_clause_chars: int = 20) -> None:
        self._buffer: str = ""
        self._min_clause_chars = min_clause_chars

    def feed(self, token: str) -> list[str]:
        """Appends an LLM token and returns zero or more complete chunks."""
        if not token:
            return []
        self._buffer += token
        chunks: list[str] = []

        while True:
            match = _SENTENCE_BREAK_RE.search(self._buffer)
            if match:
                split_idx = match.end()
                chunk = self._buffer[:split_idx].strip()
                self._buffer = self._buffer[split_idx:].lstrip()
                if chunk:
                    chunks.append(chunk)
                continue

            if len(self._buffer) >= self._min_clause_chars:
                clause = _CLAUSE_BREAK_RE.search(self._buffer)
                if clause and clause.end() >= 12:
                    split_idx = clause.end()
                    chunk = self._buffer[:split_idx].strip()
                    self._buffer = self._buffer[split_idx:].lstrip()
                    if chunk:
                        chunks.append(chunk)
                    continue
                # No usable comma yet. Split at a word boundary around the
                # threshold so Cartesia can start speaking after ~20 characters
                # instead of waiting for the whole sentence. Never splits a
                # number or currency token because it only cuts at whitespace.
                split_idx = self._word_break_index()
                if split_idx:
                    chunk = self._buffer[:split_idx].strip()
                    self._buffer = self._buffer[split_idx:].lstrip()
                    if chunk:
                        chunks.append(chunk)
                    continue
            break

        return chunks

    def _word_break_index(self) -> int:
        """Last space inside the first ~28 chars, or 0 when there is none."""
        window = self._buffer[: self._min_clause_chars + 8]
        idx = window.rfind(" ")
        if idx < max(10, self._min_clause_chars // 2):
            return 0
        before = self._buffer[:idx].rstrip()
        if _NUMBER_TAIL_RE.search(before):
            # Never cut right after a number or currency symbol: the unit may
            # be the next token ("₹1.25" + "Cr", "3" + "years"). Wait for the
            # word after it, then split there.
            return 0
        return idx + 1

    def flush(self) -> Optional[str]:
        """Flushes any remaining buffered text when the LLM stream completes."""
        remaining = self._buffer.strip()
        self._buffer = ""
        return remaining if remaining else None


# ------------------------------------------------------------------------------
# Telugu number words
# ------------------------------------------------------------------------------

_TELUGU_ONES = {
    0: "సున్నా", 1: "ఒకటి", 2: "రెండు", 3: "మూడు", 4: "నాలుగు",
    5: "ఐదు", 6: "ఆరు", 7: "ఏడు", 8: "ఎనిమిది", 9: "తొమ్మిది",
    10: "పది", 11: "పదకొండు", 12: "పన్నెండు", 13: "పదమూడు", 14: "పద్నాలుగు",
    15: "పదిహేను", 16: "పదహారు", 17: "పదిహేడు", 18: "పద్దెనిమిది", 19: "పంతొమ్మిది",
}
_TELUGU_TENS = {
    20: "ఇరవై", 30: "ముప్పై", 40: "నలభై", 50: "యాభై",
    60: "అరవై", 70: "డెబ్బై", 80: "ఎనభై", 90: "తొంభై",
}


def int_to_telugu(n: int, modifier: bool = False) -> str:
    """Converts a non-negative integer into natural Telugu words (e.g. 50 -> 'యాభై')."""
    if n < 0:
        return "మైనస్ " + int_to_telugu(-n, modifier=modifier)
    if n == 1:
        return "ఒక" if modifier else "ఒకటి"
    if n < 20:
        return _TELUGU_ONES[n]
    if n < 100:
        tens, rem = divmod(n, 10)
        base = _TELUGU_TENS[tens * 10]
        return base if rem == 0 else f"{base} {_TELUGU_ONES[rem]}"
    if n < 1000:
        hundreds, rem = divmod(n, 100)
        head = "వంద" if hundreds == 1 else f"{_TELUGU_ONES[hundreds]} వందలు"
        if rem == 0:
            return head
        prefix = "వంద" if hundreds == 1 else f"{_TELUGU_ONES[hundreds]} వందల"
        return f"{prefix} {int_to_telugu(rem, modifier=modifier)}"
    if n < 100_000:
        thousands, rem = divmod(n, 1000)
        head = "వెయ్యి" if thousands == 1 else f"{int_to_telugu(thousands, modifier=True)} వేలు"
        if rem == 0:
            return head
        prefix = "వెయ్యి" if thousands == 1 else f"{int_to_telugu(thousands, modifier=True)} వేల"
        return f"{prefix} {int_to_telugu(rem, modifier=modifier)}"
    if n < 10_000_000:
        lakhs, rem = divmod(n, 100_000)
        head = "ఒక లక్ష" if lakhs == 1 else f"{int_to_telugu(lakhs, modifier=True)} లక్షలు"
        if rem == 0:
            return head
        prefix = "ఒక లక్ష" if lakhs == 1 else f"{int_to_telugu(lakhs, modifier=True)} లక్షల"
        return f"{prefix} {int_to_telugu(rem, modifier=modifier)}"
    crores, rem = divmod(n, 10_000_000)
    head = "ఒక కోటి" if crores == 1 else f"{int_to_telugu(crores, modifier=True)} కోట్లు"
    if rem == 0:
        return head
    prefix = "ఒక కోటి" if crores == 1 else f"{int_to_telugu(crores, modifier=True)} కోట్ల"
    return f"{prefix} {int_to_telugu(rem, modifier=modifier)}"


def digits_to_telugu(digits: str) -> str:
    """Converts a long digit sequence (like a phone number) into digit-by-digit Telugu."""
    return " ".join(_TELUGU_ONES[int(ch)] for ch in digits if ch.isdigit())


# ------------------------------------------------------------------------------
# English number words (for BHK / lakhs / crore, which Indian callers say in
# English even inside a Telugu sentence: "two BHK", "fifty lakhs").
# ------------------------------------------------------------------------------

_ENGLISH_ONES = {
    0: "zero", 1: "one", 2: "two", 3: "three", 4: "four", 5: "five",
    6: "six", 7: "seven", 8: "eight", 9: "nine", 10: "ten",
    11: "eleven", 12: "twelve", 13: "thirteen", 14: "fourteen", 15: "fifteen",
    16: "sixteen", 17: "seventeen", 18: "eighteen", 19: "nineteen",
}
_ENGLISH_TENS = {
    20: "twenty", 30: "thirty", 40: "forty", 50: "fifty",
    60: "sixty", 70: "seventy", 80: "eighty", 90: "ninety",
}


def int_to_english(n: int) -> str:
    """Converts a non-negative integer to English words (0 -> 'zero')."""
    if n < 0:
        return "minus " + int_to_english(-n)
    if n < 20:
        return _ENGLISH_ONES[n]
    if n < 100:
        tens, rem = divmod(n, 10)
        base = _ENGLISH_TENS[tens * 10]
        return base if rem == 0 else f"{base} {_ENGLISH_ONES[rem]}"
    if n < 1000:
        hundreds, rem = divmod(n, 100)
        head = f"{_ENGLISH_ONES[hundreds]} hundred"
        return head if rem == 0 else f"{head} {int_to_english(rem)}"
    if n < 1_000_000:
        thousands, rem = divmod(n, 1000)
        head = f"{int_to_english(thousands)} thousand"
        return head if rem == 0 else f"{head} {int_to_english(rem)}"
    millions, rem = divmod(n, 1_000_000)
    head = f"{int_to_english(millions)} million"
    return head if rem == 0 else f"{head} {int_to_english(rem)}"


def int_to_english_indian(n: int) -> str:
    """English words using Indian grouping: 5,000,000 -> 'fifty lakhs'."""
    if n < 0:
        return "minus " + int_to_english_indian(-n)
    if n >= 10_000_000:
        crores, rem = divmod(n, 10_000_000)
        head = f"{int_to_english(crores)} crore" + ("" if crores == 1 else "s")
        return head if rem == 0 else f"{head} {int_to_english_indian(rem)}"
    if n >= 100_000:
        lakhs, rem = divmod(n, 100_000)
        head = f"{int_to_english(lakhs)} lakh" + ("" if lakhs == 1 else "s")
        return head if rem == 0 else f"{head} {int_to_english_indian(rem)}"
    if n >= 1000:
        thousands, rem = divmod(n, 1000)
        head = f"{int_to_english(thousands)} thousand"
        return head if rem == 0 else f"{head} {int_to_english_indian(rem)}"
    return int_to_english(n)


def digits_to_english(digits: str) -> str:
    """Digit-by-digit English for the fractional part of a decimal."""
    return " ".join(_ENGLISH_ONES[int(ch)] for ch in digits if ch.isdigit())


def english_number_text(raw: str) -> str:
    """'50' -> 'fifty', '1.25' -> 'one point two five'."""
    raw = raw.strip()
    if "." in raw:
        whole, frac = raw.split(".", 1)
        whole_word = int_to_english(int(whole)) if whole else "zero"
        return f"{whole_word} point {digits_to_english(frac)}"
    return int_to_english(int(raw))



# Ordinals: 1st -> మొదటి, 23rd -> ఇరవై మూడవ
_TELUGU_ORDINALS = {
    0: "సున్నావ", 1: "మొదటి", 2: "రెండవ", 3: "మూడవ", 4: "నాలుగవ", 5: "ఐదవ",
    6: "ఆరవ", 7: "ఏడవ", 8: "ఎనిమిదవ", 9: "తొమ్మిదవ", 10: "పదవ",
    11: "పదకొండవ", 12: "పన్నెండవ", 13: "పదమూడవ", 14: "పద్నాలుగవ",
    15: "పదిహేనవ", 16: "పదహారవ", 17: "పదిహేడవ", 18: "పద్దెనిమిదవ",
    19: "పంతొమ్మిదవ", 20: "ఇరవయ్యవ", 30: "ముప్పయ్యవ", 40: "నలభయ్యవ",
    50: "యాభయ్యవ", 60: "అరవయ్యవ", 70: "డెబ్బయ్యవ", 80: "ఎనభయ్యవ", 90: "తొంభయ్యవ",
}
_TELUGU_ORDINAL_UNITS = {
    1: "ఒకటవ", 2: "రెండవ", 3: "మూడవ", 4: "నాలుగవ", 5: "ఐదవ",
    6: "ఆరవ", 7: "ఏడవ", 8: "ఎనిమిదవ", 9: "తొమ్మిదవ",
}


def int_to_telugu_ordinal(n: int) -> str:
    """Converts an integer into a Telugu ordinal word (1 -> మొదటి, 5 -> ఐదవ)."""
    if n in _TELUGU_ORDINALS:
        return _TELUGU_ORDINALS[n]
    if n < 100:
        tens, rem = divmod(n, 10)
        base = _TELUGU_TENS[tens * 10]
        return f"{base} {_TELUGU_ORDINAL_UNITS.get(rem, 'వ')}"
    return f"{int_to_telugu(n)}వ"


# ------------------------------------------------------------------------------
# Lexicons (editable without touching the logic)
# ------------------------------------------------------------------------------

# English / loan words -> Telugu spelling. Writing them in Telugu script is what
# gives the Indian accent instead of Cartesia reading Latin with an English voice.
_TELUGU_LOANWORDS = {
    "sir": "సార్",
    "madam": "మేడమ్",
    "ok": "ఓకే",
    "okay": "ఓకే",
    "whatsapp": "వాట్సాప్",
    "whats app": "వాట్సాప్",
    "flat": "ఫ్లాట్",
    "flats": "ఫ్లాట్స్",
    "villa": "విల్లా",
    "villas": "విల్లాలు",
    "plot": "ప్లాట్",
    "plots": "ప్లాట్లు",
    "budget": "బడ్జెట్",
    "loan": "లోన్",
    "bank": "బ్యాంక్",
    "site": "సైట్",
    "visit": "విజిట్",
    "email": "ఈమెయిల్",
    "gmail": "జీమెయిల్",
    "online": "ఆన్‌లైన్",
    "office": "ఆఫీస్",
    "agent": "ఏజెంట్",
    "apartment": "అపార్ట్‌మెంట్",
    "project": "ప్రాజెక్ట్",
    "builder": "బిల్డర్",
    "floor": "ఫ్లోర్",
    "lift": "లిఫ్ట్",
    "parking": "పార్కింగ్",
    "gym": "జిమ్",
    "clubhouse": "క్లబ్‌హౌస్",
    "call": "కాల్",
    "message": "మెసేజ్",
    "number": "నంబర్",
    "address": "అడ్రస్",
    "family": "ఫ్యామిలీ",
    "road": "రోడ్",
    "hospital": "హాస్పిటల్",
    "school": "స్కూల్",
    "college": "కాలేజ్",
    "metro": "మెట్రో",
    "airport": "ఎయిర్‌పోర్ట్",
    "total": "టోటల్",
    "price": "ప్రైస్",
    "advance": "అడ్వాన్స్",
    "registration": "రిజిస్ట్రేషన్",
    "document": "డాక్యుమెంట్",
    "agreement": "అగ్రిమెంట్",
    "maintenance": "మెయింటెనెన్స్",
    "possession": "పొజెషన్",
    "north": "నార్త్",
    "south": "సౌత్",
    "east": "ఈస్ట్",
    "west": "వెస్ట్",
    # Abbreviations (Sunitha & Sunitha Devi, Table 8)
    "dr": "డాక్టర్",
    "mr": "మిస్టర్",
    "mrs": "మిసెస్",
    "kg": "కిలోగ్రామ్",
    "km": "కిలోమీటర్",
    "mm": "మిల్లీమీటర్",
    # Cities / states commonly written in Latin
    "hyderabad": "హైదరాబాద్",
    "secunderabad": "సికింద్రాబాద్",
    "mumbai": "ముంబై",
    "kolkata": "కోల్కతా",
    "delhi": "ఢిల్లీ",
    "new delhi": "న్యూఢిల్లీ",
    "bengaluru": "బెంగళూరు",
    "bangalore": "బెంగళూరు",
    "chennai": "చెన్నై",
    "pune": "పూణే",
    "visakhapatnam": "విశాఖపట్నం",
    "vizag": "విజాగ్",
    "vijayawada": "విజయవాడ",
    "guntur": "గుంటూరు",
    "warangal": "వరంగల్",
    "tirupati": "తిరుపతి",
    "nellore": "నెల్లూరు",
    "kurnool": "కర్నూలు",
    "rajahmundry": "రాజమహేంద్రి",
    "kakinada": "కాకినాడ",
    "karimnagar": "కరీంనగర్",
    "nizamabad": "నిజామాబాద్",
    "khammam": "ఖమ్మం",
    "anantapur": "అనంతపురం",
    "kadapa": "కడప",
    "ongole": "ఒంగోలు",
    "srikakulam": "శ్రీకాకుళం",
    "vizianagaram": "విజయనగరం",
    "telangana": "తెలంగాణ",
    "andhra pradesh": "ఆంధ్రప్రదేశ్",
    "andhra": "ఆంధ్రా",
    "ap": "ఏపీ",
    "ts": "టీఎస్",
}

# Telugu spellings Cartesia tends to flatten or mispronounce.
# Kept separate so it is easy to extend after listening tests.
_TELUGU_PRONUNCIATION_FIXES = {
    "సర్": "సార్",          # "sar" -> "saar"
    "యాబై": "యాభై",         # spelling variant -> standard
    "నలబై": "నలభై",
    "రుపాయలు": "రూపాయలు",
    "రూపాయ": "రూపాయి",
    "కోట్ల": "కోట్ల",
}

# Words that carry feeling; their final short vowel is lengthened at the end of a
# phrase ("అవును" -> "అవునూ", "బాగుంది" -> "బాగుందీ"). Facts never change.
_TELUGU_EMPHASIS_WORDS = (
    "అవును",
    "బాగుంది",
    "మంచిది",
    "ఫర్వాలేదు",
    "పర్వాలేదు",
    "సరి",
    "చెప్పండి",
    "తెలుసు",
)

# Discourse markers get a short pause after them, the way people actually speak.
_TELUGU_DISCOURSE_MARKERS = ("సరే", "అవును", "అయితే", "అలాగా", "ఓకే")

# Units written in English, expanded to Telugu words.
_UNIT_WORDS = {
    "years": "సంవత్సరాలు",
    "year": "సంవత్సరం",
    "months": "నెలలు",
    "month": "నెల",
    "days": "రోజులు",
    "day": "రోజు",
    "weeks": "వారాలు",
    "week": "వారం",
    "hours": "గంటలు",
    "hour": "గంట",
    "minutes": "నిమిషాలు",
    "minute": "నిమిషం",
    "seconds": "సెకన్లు",
    "second": "సెకను",
}

# Oblique stems for units followed by a case marker:
# "3 years లో" -> "మూడు సంవత్సరాలలో" (not "సంవత్సరాలు లో").
_UNIT_OBLIQUE = {
    "సంవత్సరాలు": "సంవత్సరాల",
    "నెలలు": "నెలల",
    "రోజులు": "రోజుల",
    "వారాలు": "వారాల",
    "గంటలు": "గంటల",
    "నిమిషాలు": "నిమిషాల",
    "సెకన్లు": "సెకన్ల",
}

# ------------------------------------------------------------------------------
# Compiled patterns
# ------------------------------------------------------------------------------

_TELUGU_RANGE = "\u0C00-\u0C7F"

_MARKDOWN_RE = re.compile(r"[*_`#]+")
_EMOJI_RE = re.compile(
    "[" "\U0001F300-\U0001FAFF" "\U00002700-\U000027BF" "\U0001F1E6-\U0001F1FF" "\U00002600-\U000026FF" "]+"
)
_BRACKETS_RE = re.compile(r"[()\[\]{}]")
_DASHES_RE = re.compile(r"[\u2013\u2014]")
# Commas inside any number: 1,450 / 50,00,000 / 1,50,000
_NUMBER_COMMA_RE = re.compile(r"(?<=\d),(?=\d)")

_RUPEE_PREFIX = r"(?:₹|Rs\.?|INR|రూ\.?)"
_RANGE_CURRENCY_RE = re.compile(
    _RUPEE_PREFIX + r"?\s*(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)\s*"
    r"(Cr|crores?|lakhs?|lacs?|లక్షలు|లక్షల|లక్ష|కోట్లు|కోట్ల|కోటి)(?=$|[\s.,!?])",
    re.IGNORECASE,
)
_RUPEE_CRORE_RE = re.compile(
    r"(?:" + _RUPEE_PREFIX + r"\s*)?(\d+(?:\.\d+)?)\s*"
    r"(?:Cr|crores?|కోట్లు|కోట్ల|కోటి)(?=$|[\s.,!?])",
    re.IGNORECASE,
)
_RUPEE_LAKH_RE = re.compile(
    r"(?:" + _RUPEE_PREFIX + r"\s*)?(\d+(?:\.\d+)?)\s*"
    r"(?:lakhs?|lacs?|L|లక్షలు|లక్షల|లక్ష)(?=$|[\s.,!?])",
    re.IGNORECASE,
)
_RUPEE_PLAIN_RE = re.compile(
    _RUPEE_PREFIX + r"\s*(\d+(?:\.\d+)?)(?!\d)", re.IGNORECASE
)
# Only the symbol itself is stripped; "రూ" is part of the word "రూపాయలు".
_RUPEE_SYMBOL_RE = re.compile(r"₹")

_BHK_RE = re.compile(r"\b(\d+)\s*BHK\b", re.IGNORECASE)
_SQFT_RE = re.compile(r"\b(\d+(?:\.\d+)?)\s*(?:sq\.?\s*ft\.?|sqft|sft)\b", re.IGNORECASE)
_SQYD_RE = re.compile(r"\b(\d+(?:\.\d+)?)\s*(?:sq\.?\s*yds?\.?|sqyd)\b", re.IGNORECASE)

# English-unit pass (mixed style): digits + a unit Indians say in English.
_EN_BHK_RE = re.compile(r"\b(\d+(?:\.\d+)?)\s*BHK\b", re.IGNORECASE)
_EN_RANGE_CURRENCY_RE = re.compile(
    _RUPEE_PREFIX + r"?\s*(\d+(?:\.\d+)?)\s*[-\u2013]\s*(\d+(?:\.\d+)?)\s*"
    r"(Cr|crores?|lakhs?|lacs?)(?=$|[\s.,!?])",
    re.IGNORECASE,
)
_EN_CRORE_RE = re.compile(
    r"(?:" + _RUPEE_PREFIX + r"\s*)?(\d+(?:\.\d+)?)\s*"
    r"(?:Cr|crores?)(?=$|[\s.,!?])",
    re.IGNORECASE,
)
_EN_LAKH_RE = re.compile(
    r"(?:" + _RUPEE_PREFIX + r"\s*)?(\d+(?:\.\d+)?)\s*"
    r"(?:lakhs?|lacs?|L)(?=$|[\s.,!?])",
    re.IGNORECASE,
)

# Telugu spellings the model may already emit; map the ones that Cartesia
# mispronounces back to the English term.
_TELUGU_TERM_TO_ENGLISH = {
    "బీహెచ్‌కే": "BHK",
    "లక్షలు": "lakhs",
    "లక్షల": "lakhs",
    "లక్ష": "lakh",
}
_TELUGU_TERM_RE = re.compile(
    r"(?<![" + _TELUGU_RANGE + r"])(" + "|".join(
        re.escape(k) for k in sorted(_TELUGU_TERM_TO_ENGLISH, key=len, reverse=True)
    ) + r")(?![" + _TELUGU_RANGE + r"])"
)

# 10-digit Indian phone numbers, optionally with +91 and spaces/dashes.
_PHONE_RE = re.compile(r"(?<!\d)(?:\+?91[\s-]?)?(?:\d[\s-]?){10}(?!\d)")

_TIME_RE = re.compile(
    r"(?<![\d:])(\d{1,2}):(\d{2})(?::(\d{2}))?"
    r"(?:\s*(AM|PM|ఏఎం|పీఎం))?"
    r"(?:\s*(కి|కు))?(?![\d:])",
    re.IGNORECASE,
)
_PERCENT_RANGE_RE = re.compile(
    r"(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)\s*%"
)
_PERCENT_RE = re.compile(r"(\d+(?:\.\d+)?)\s*%")
_ORDINAL_RE = re.compile(r"\b(\d+)(st|nd|rd|th)\b", re.IGNORECASE)
_DECIMAL_RE = re.compile(r"(?<![\d.])(\d+)\.(\d+)(?![\d])")
_PLAIN_NUMBER_RE = re.compile(r"\b\d+\b")

_UNIT_RE = re.compile(
    r"(?<![A-Za-z])(" + "|".join(sorted(_UNIT_WORDS, key=len, reverse=True)) + r")(?![A-Za-z])",
    re.IGNORECASE,
)

_LOANWORD_RE = re.compile(
    r"(?<![A-Za-z])(" + "|".join(
        re.escape(k) for k in sorted(_TELUGU_LOANWORDS, key=len, reverse=True)
    ) + r")(?![A-Za-z])",
    re.IGNORECASE,
)

_PRONUNCIATION_RE = re.compile(
    r"(?<![" + _TELUGU_RANGE + r"])(" + "|".join(
        re.escape(k) for k in sorted(_TELUGU_PRONUNCIATION_FIXES, key=len, reverse=True)
    ) + r")(?![" + _TELUGU_RANGE + r"])"
)

_UNIT_CASE_RE = re.compile(
    r"(" + "|".join(
        re.escape(k) for k in sorted(_UNIT_OBLIQUE, key=len, reverse=True)
    ) + r")\s+(లో|కి|కు|నుంచి|నుండి|వరకు)"
)

_EMPHASIS_RE = re.compile(
    r"(?<![" + _TELUGU_RANGE + r"])(" + "|".join(
        re.escape(w) for w in sorted(_TELUGU_EMPHASIS_WORDS, key=len, reverse=True)
    ) + r")(?=[\s]*[.!?,…]|$)"
)

_DISCOURSE_RE = re.compile(
    r"(^|[.!?…]\s+)(" + "|".join(
        re.escape(w) for w in _TELUGU_DISCOURSE_MARKERS
    ) + r")(?!\s*[,…])(?=\s+\S)"
)

_SYMBOLS = {
    "$": " డాలర్ ",
    "£": " పౌండ్ ",
    "€": " యూరో ",
    "&": " మరియు ",
    "+": " ప్లస్ ",
}

# final short vowel -> its long form (Telugu emphasis)
_LONG_VOWEL = {
    "\u0C41": "\u0C42",  # ు -> ూ
    "\u0C3F": "\u0C40",  # ి -> ీ
    "\u0C46": "\u0C47",  # ె -> ే
    "\u0C4A": "\u0C4B",  # ొ -> ో
    "\u0C43": "\u0C44",  # ృ -> ౄ
}


class OutputNormalizer:
    """
    Normalizes complete LLM text chunks into clean spoken Telugu for TTS.
    """

    def __init__(
        self,
        emphasis: Optional[str] = None,
        max_emphasis_per_chunk: int = 2,
    ) -> None:
        level = (emphasis or os.environ.get("TTS_EMPHASIS", "on")).strip().lower()
        self.emphasis_on = level not in {"off", "0", "false", "no"}
        self.max_emphasis_per_chunk = max(0, int(max_emphasis_per_chunk))
        # Real-estate units are said in English by Telugu callers: "two BHK",
        # "fifty lakhs". Set TTS_NUMBER_STYLE=telugu to restore the old
        # all-Telugu reading without touching any other behaviour.
        style = os.environ.get("TTS_NUMBER_STYLE", "mixed").strip().lower()
        self.english_units = style not in {"telugu", "te", "off", "0", "false", "no"}

    def normalize(self, text: str) -> str:
        """Converts written numbers, currency, units, times, and markdown for speech."""
        if not text:
            return ""

        out = _MARKDOWN_RE.sub("", text)
        out = _EMOJI_RE.sub("", out)
        out = _DASHES_RE.sub("-", out)
        out = _BRACKETS_RE.sub(" ", out)

        # Indian grouping commas first: ₹50,00,000 -> ₹5000000, 1,450 -> 1450
        out = _NUMBER_COMMA_RE.sub("", out)

        # "ఆంధ్రప్రదేశ్/తెలంగాణ" -> "ఆంధ్రప్రదేశ్ లేదా తెలంగాణ" (dates keep "/")
        out = re.sub(r"(?<=[^\d\s/])/(?=[^\d\s/])", " లేదా ", out)

        # Exhibits and loanwords -> Telugu script
        out = out.replace("ఉదా:", "ఉదాహరణకు").replace("ఉదా.", "ఉదాహరణకు")
        out = _LOANWORD_RE.sub(self._replace_loanword, out)
        out = _UNIT_RE.sub(self._replace_unit, out)

        # Telephone numbers digit-by-digit (before amounts)
        out = _PHONE_RE.sub(self._replace_phone, out)

        # Mixed style: numbers attached to English real-estate units stay
        # English ("2 BHK" -> "two BHK", "50 lakhs" -> "fifty lakhs").
        if self.english_units:
            out = _EN_BHK_RE.sub(self._replace_bhk_en, out)
            out = _EN_RANGE_CURRENCY_RE.sub(self._replace_range_en, out)
            out = _EN_CRORE_RE.sub(self._replace_crore_en, out)
            out = _EN_LAKH_RE.sub(self._replace_lakh_en, out)

        # Currency / amounts
        out = _RANGE_CURRENCY_RE.sub(self._replace_range, out)
        out = _RUPEE_CRORE_RE.sub(self._replace_crore, out)
        out = _RUPEE_LAKH_RE.sub(self._replace_lakh, out)
        out = _RUPEE_PLAIN_RE.sub(self._replace_rupees, out)

        # Real-estate abbreviations & area units
        out = _BHK_RE.sub(r"\1 బీహెచ్‌కే", out)
        out = _SQFT_RE.sub(r"\1 స్క్వేర్ ఫీట్", out)
        out = _SQYD_RE.sub(r"\1 స్క్వేర్ యార్డ్స్", out)

        # Time, percentages, ordinals
        out = _TIME_RE.sub(self._replace_time, out)
        out = _PERCENT_RANGE_RE.sub(self._replace_percent_range, out)
        out = _PERCENT_RE.sub(
            lambda m: f"{self._num_str_to_telugu(m.group(1), modifier=True)} శాతం", out
        )
        out = _ORDINAL_RE.sub(lambda m: int_to_telugu_ordinal(int(m.group(1))), out)

        # Decimals, then any remaining plain number
        out = _DECIMAL_RE.sub(self._replace_decimal, out)
        out = _PLAIN_NUMBER_RE.sub(self._replace_plain_number, out)

        # Remaining written symbols
        for symbol, spoken in _SYMBOLS.items():
            out = out.replace(symbol, spoken)
        out = _RUPEE_SYMBOL_RE.sub(" ", out)

        # Article/unit agreement: "ఒకటి సంవత్సరం" -> "ఒక సంవత్సరం"
        out = re.sub(
            r"(?<![" + _TELUGU_RANGE + r"])ఒకటి (?=(?:సంవత్సరం|నెల|రోజు|వారం|గంట|నిమిషం|సెకను|లక్ష|కోటి|వేలు|వందలు|బీహెచ్))",
            "ఒక ",
            out,
        )

        # Unit + case marker: "సంవత్సరాలు లో" -> "సంవత్సరాలలో"
        out = _UNIT_CASE_RE.sub(self._fix_unit_case, out)

        # Telugu locative is a suffix, not a separate word: "తెలంగాణ లో" -> "తెలంగాణలో"
        out = re.sub(
            r"([" + _TELUGU_RANGE + r"])\s+లో(?![" + _TELUGU_RANGE + r"])",
            r"\1లో",
            out,
        )

        # Amounts before a noun take the oblique form: "లక్షలు బడ్జెట్" -> "లక్షల బడ్జెట్"
        out = re.sub(
            r"(వందలు|వేలు|లక్షలు|కోట్లు)(?=\s+(?:బడ్జెట్|రూపాయలు|ఇల్లు|ఫ్లాట్|విల్లా|ప్లాట్|ప్రాజెక్ట్|కోసం|అపార్ట్‌మెంట్))",
            lambda m: m.group(1)[:-1],
            out,
        )

        # Currency word agreement: "యాభై లక్షలు రూపాయలు" -> "యాభై లక్షల రూపాయలు"
        out = re.sub(
            r"(వందలు|వేలు|లక్షలు|కోట్లు) రూపాయలు",
            lambda m: m.group(1)[:-1] + " రూపాయలు",
            out,
        )

        # Terms Cartesia mispronounces in Telugu script -> English spelling.
        if self.english_units:
            out = _TELUGU_TERM_RE.sub(
                lambda m: _TELUGU_TERM_TO_ENGLISH[m.group(1)], out
            )

        # Drop CJK characters that multilingual models occasionally leak.
        out = _CJK_RE.sub("", out)

        # Telugu pronunciation fixes + natural prosody
        out = _PRONUNCIATION_RE.sub(self._replace_pronunciation, out)
        out = _DISCOURSE_RE.sub(r"\1\2,", out)
        out = self._apply_emphasis(out)

        # Tidy spacing / duplicate punctuation
        out = re.sub(r"\s+([,.!?…])", r"\1", out)
        out = re.sub(r"([,!?…])\1+", r"\1", out)
        out = re.sub(r"\s{2,}", " ", out)
        return out.strip()

    # ------------------------------------------------------------------
    # Token replacers
    # ------------------------------------------------------------------

    @staticmethod
    def _replace_loanword(match: re.Match[str]) -> str:
        return _TELUGU_LOANWORDS.get(match.group(0).lower(), match.group(0))

    @staticmethod
    def _replace_unit(match: re.Match[str]) -> str:
        return _UNIT_WORDS.get(match.group(0).lower(), match.group(0))

    @staticmethod
    def _replace_pronunciation(match: re.Match[str]) -> str:
        return _TELUGU_PRONUNCIATION_FIXES.get(match.group(0), match.group(0))

    @staticmethod
    def _fix_unit_case(match: re.Match[str]) -> str:
        stem = _UNIT_OBLIQUE[match.group(1)]
        suffix = match.group(2)
        if suffix in {"లో", "కి", "కు"}:
            return stem + suffix
        return f"{stem} {suffix}"

    @staticmethod
    def _replace_phone(match: re.Match[str]) -> str:
        digits = re.sub(r"\D", "", match.group(0))
        return digits_to_telugu(digits)

    @staticmethod
    def _num_str_to_telugu(num_str: str, modifier: bool = False) -> str:
        if "." in num_str:
            left, right = num_str.split(".", 1)
            return f"{int_to_telugu(int(left))} పాయింట్ {digits_to_telugu(right)}"
        return int_to_telugu(int(num_str), modifier=modifier)

    @staticmethod
    def _replace_plain_number(match: re.Match[str]) -> str:
        raw = match.group(0)
        # Only true phone-length sequences are read digit by digit.
        if len(raw) >= 10:
            return digits_to_telugu(raw)
        return int_to_telugu(int(raw))

    @staticmethod
    def _replace_decimal(match: re.Match[str]) -> str:
        whole, frac = match.group(1), match.group(2)
        return f"{int_to_telugu(int(whole))} పాయింట్ {digits_to_telugu(frac)}"

    def _replace_rupees(self, match: re.Match[str]) -> str:
        raw = match.group(1)
        # Large rupee amounts read naturally in English lakhs/crores.
        if self.english_units and "." not in raw and int(raw) >= 100_000:
            return f"{int_to_english_indian(int(raw))} rupees"
        # Small currency decimals are rupees + paisa, not bare decimals.
        if "." in raw:
            whole_s, frac_s = raw.split(".", 1)
            whole, frac = int(whole_s), int(frac_s.ljust(2, "0")[:2])
            if whole < 100:
                rupee_word = "రూపాయ" if whole == 1 else "రూపాయలు"
                paisa_word = "పైసా" if frac == 1 else "పైసలు"
                if frac == 0:
                    return f"{int_to_telugu(whole, modifier=True)} {rupee_word}"
                return (
                    f"{int_to_telugu(whole, modifier=True)} {rupee_word} "
                    f"{int_to_telugu(frac, modifier=True)} {paisa_word}"
                )
        return f"{raw} రూపాయలు"

    @staticmethod
    def _replace_bhk_en(match: re.Match[str]) -> str:
        return f"{english_number_text(match.group(1))} BHK"

    @staticmethod
    def _replace_lakh_en(match: re.Match[str]) -> str:
        raw = match.group(1)
        unit = "lakh" if float(raw) < 2 else "lakhs"
        return f"{english_number_text(raw)} {unit}"

    @staticmethod
    def _replace_crore_en(match: re.Match[str]) -> str:
        raw = match.group(1)
        unit = "crore" if float(raw) < 2 else "crores"
        return f"{english_number_text(raw)} {unit}"

    @staticmethod
    def _replace_range_en(match: re.Match[str]) -> str:
        low, high, unit = match.group(1), match.group(2), match.group(3).lower()
        word = "crore" if unit.startswith("cr") else "lakhs"
        return (
            f"{english_number_text(low)} to {english_number_text(high)} {word}"
        )

    @staticmethod
    def _replace_crore(match: re.Match[str]) -> str:
        """Converts decimal crores (e.g. 1.25 Cr -> 'ఒక కోటి ఇరవై ఐదు లక్షలు')."""
        val = float(match.group(1))
        whole = int(val)
        lakhs = int(round((val - whole) * 100))
        if lakhs == 100:
            whole += 1
            lakhs = 0
        if lakhs == 0:
            return "ఒక కోటి" if whole == 1 else f"{int_to_telugu(whole, modifier=True)} కోట్లు"
        crore_part = "ఒక కోటి" if whole == 1 else f"{int_to_telugu(whole, modifier=True)} కోట్ల"
        lakh_word = "లక్ష" if lakhs == 1 else "లక్షలు"
        lakh_part = f"{int_to_telugu(lakhs, modifier=True)} {lakh_word}"
        return f"{crore_part} {lakh_part}" if whole > 0 else lakh_part

    @staticmethod
    def _replace_lakh(match: re.Match[str]) -> str:
        """Converts decimal lakhs (e.g. 1.5 lakhs -> 'ఒక లక్ష యాభై వేలు')."""
        val = float(match.group(1))
        whole = int(val)
        thousands = int(round((val - whole) * 100))
        if thousands == 100:
            whole += 1
            thousands = 0
        if thousands == 0:
            return "ఒక లక్ష" if whole == 1 else f"{int_to_telugu(whole, modifier=True)} లక్షలు"
        lakh_part = "ఒక లక్ష" if whole == 1 else f"{int_to_telugu(whole, modifier=True)} లక్షల"
        thousand_part = f"{int_to_telugu(thousands, modifier=True)} వేలు"
        return f"{lakh_part} {thousand_part}" if whole > 0 else thousand_part

    @staticmethod
    def _replace_range(match: re.Match[str]) -> str:
        low, high, unit = match.group(1), match.group(2), match.group(3)
        telugu_unit = {
            "cr": "కోట్లు", "crore": "కోట్లు", "crores": "కోట్లు",
            "lakh": "లక్షలు", "lakhs": "లక్షలు", "lac": "లక్షలు", "lacs": "లక్షలు",
            "లక్షలు": "లక్షలు", "లక్ష": "లక్షలు",
            "కోట్లు": "కోట్లు", "కోటి": "కోట్లు",
        }.get(unit.lower(), unit)
        low_te = OutputNormalizer._num_str_to_telugu(low, modifier=True)
        high_te = OutputNormalizer._num_str_to_telugu(high, modifier=True)
        return f"{low_te} నుండి {high_te} {telugu_unit}"

    @staticmethod
    def _replace_percent_range(match: re.Match[str]) -> str:
        low = OutputNormalizer._num_str_to_telugu(match.group(1), modifier=True)
        high = OutputNormalizer._num_str_to_telugu(match.group(2), modifier=True)
        return f"{low} నుంచి {high} శాతం వరకు"

    @staticmethod
    def _replace_time(match: re.Match[str]) -> str:
        hour = int(match.group(1))
        minute = int(match.group(2))
        period = (match.group(4) or "").upper()
        suffix = match.group(5) or ""
        spoken_period = OutputNormalizer._time_period(hour, period)
        hour_word = int_to_telugu(hour)
        if match.group(3):
            seconds = int(match.group(3))
            return (
                f"{spoken_period} {hour_word} గంటలు {int_to_telugu(minute)} నిమిషాలు "
                f"{int_to_telugu(seconds)} సెకన్లు"
            )
        if suffix:
            if minute == 0:
                return f"{spoken_period} {hour_word} గంటల{suffix}"
            return (
                f"{spoken_period} {hour_word} గంటల "
                f"{int_to_telugu(minute)} నిమిషాల{suffix}"
            )
        if minute == 0:
            return f"{spoken_period} {hour_word} గంటలు"
        return f"{spoken_period} {hour_word} గంటలు {int_to_telugu(minute)} నిమిషాలు"

    @staticmethod
    def _time_period(hour: int, ampm: str) -> str:
        if ampm in {"AM", "ఏఎం"}:
            if hour == 12:
                return "మధ్యాహ్నం"
            if 4 <= hour < 12:
                return "ఉదయం"
            return "రాత్రి"
        if ampm in {"PM", "పీఎం"}:
            if hour == 12:
                return "మధ్యాహ్నం"
            if 4 <= hour < 8:
                return "సాయంత్రం"
            if 8 <= hour < 12:
                return "రాత్రి"
            return "మధ్యాహ్నం"
        # 24-hour clock
        if 4 <= hour < 12:
            return "ఉదయం"
        if 12 <= hour < 16:
            return "మధ్యాహ్నం"
        if 16 <= hour < 20:
            return "సాయంత్రం"
        return "రాత్రి"

    # ------------------------------------------------------------------
    # Prosody
    # ------------------------------------------------------------------

    @staticmethod
    def _lengthen_final_vowel(word: str) -> str:
        if not word:
            return word
        last = word[-1]
        return word[:-1] + _LONG_VOWEL[last] if last in _LONG_VOWEL else word

    def _apply_emphasis(self, text: str) -> str:
        if not self.emphasis_on or self.max_emphasis_per_chunk <= 0:
            return text
        remaining = [self.max_emphasis_per_chunk]

        def _repl(match: re.Match[str]) -> str:
            if remaining[0] <= 0:
                return match.group(0)
            stretched = self._lengthen_final_vowel(match.group(1))
            if stretched != match.group(1):
                remaining[0] -= 1
            return stretched

        return _EMPHASIS_RE.sub(_repl, text)


async def stream_normalize_for_tts(
    text_stream: AsyncIterable[str],
    chunker: Optional[SpeechChunker] = None,
    normalizer: Optional[OutputNormalizer] = None,
) -> AsyncIterator[str]:
    """
    Async generator wrapping LiveKit's streamed LLM text for `Agent.tts_node`.
    Buffers tokens into safe chunks, normalizes each chunk for Telugu speech,
    and yields them incrementally without waiting for full LLM completion.

    The first chunk is intentionally short (~20 characters): Cartesia can start
    speaking after one short clause instead of waiting for a whole sentence,
    which removes 300+ ms from time-to-first-audio on long replies.
    """
    active_chunker = chunker or SpeechChunker(
        min_clause_chars=int(os.environ.get("TTS_CHUNK_MIN_CHARS", "20"))
    )
    active_normalizer = normalizer or OutputNormalizer()

    in_chars = 0
    out_chars = 0
    chunks = 0
    changed = 0
    try:
        async for token in text_stream:
            in_chars += len(token)
            for chunk in active_chunker.feed(token):
                normalized = active_normalizer.normalize(chunk)
                if normalized and _SPEAKABLE_RE.search(normalized):
                    chunks += 1
                    out_chars += len(normalized)
                    if normalized != chunk:
                        changed += 1
                    yield normalized + " "

        tail = active_chunker.flush()
        if tail:
            in_chars += len(tail)
            normalized_tail = active_normalizer.normalize(tail)
            if normalized_tail and _SPEAKABLE_RE.search(normalized_tail):
                chunks += 1
                out_chars += len(normalized_tail)
                if normalized_tail != tail:
                    changed += 1
                yield normalized_tail
    finally:
        # Visible proof that the Telugu output normalizer ran for this reply.
        if in_chars:
            log.info(
                "tts.normalized",
                in_chars=in_chars,
                out_chars=out_chars,
                chunks=chunks,
                changed_chunks=changed,
            )
