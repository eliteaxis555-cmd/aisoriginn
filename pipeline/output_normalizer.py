# ==============================================================================
# pipeline/output_normalizer.py — Chunk-Based Output Normalization for TTS
#
# Implements Engineered Solution 1 + Addendum:
#   1. SpeechChunker: Buffers streamed LLM tokens and emits complete,
#      speech-safe chunks without splitting numbers, currency, ranges, or times.
#   2. OutputNormalizer: Converts structured/written expressions (₹1.25 Cr,
#      1,450 sq ft, 2BHK, 11:30 AM, 50%, markdown) into clean spoken Telugu/Tenglish
#      before Cartesia TTS synthesis, while keeping raw LLM text untouched.
# ==============================================================================

from __future__ import annotations

import re
from typing import AsyncIterable, AsyncIterator, Optional

# Sentence-ending punctuation followed by whitespace (avoiding decimals like 1.25)
_SENTENCE_BREAK_RE = re.compile(r"(?<!\d)[.!?।](?=\s|$)|\n+")
# Clause boundary (comma/semicolon not inside a number like 1,450)
_CLAUSE_BREAK_RE = re.compile(r"(?<!\d)[,;](?=\s)")

# Output normalization patterns (applied to complete speech chunks)
_MARKDOWN_RE = re.compile(r"[*_`#]+")
_COMMA_NUMBER_RE = re.compile(r"(?<=\d),(?=\d{2,3}\b)")
_RANGE_CURRENCY_RE = re.compile(
    r"(?:₹|Rs\.?|INR)?\s*(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)\s*(Cr|crores?|lakhs?|lacs?|లక్షలు|కోట్లు|కోటి)(?=$|[\s.,!?])",
    re.IGNORECASE,
)
_RUPEE_CRORE_RE = re.compile(
    r"(?:(?:₹|Rs\.?|INR)\s*)?(\d+(?:\.\d+)?)\s*(?:Cr|crores?|కోట్లు|కోటి)(?=$|[\s.,!?])",
    re.IGNORECASE,
)
_RUPEE_LAKH_RE = re.compile(
    r"(?:(?:₹|Rs\.?|INR)\s*)?(\d+(?:\.\d+)?)\s*(?:lakhs?|lacs?|L|లక్షలు|లక్ష)(?=$|[\s.,!?])",
    re.IGNORECASE,
)
_RUPEE_PLAIN_RE = re.compile(r"(?:₹|Rs\.?|INR)\s*(\d+(?:\.\d+)?)\b", re.IGNORECASE)
_BHK_RE = re.compile(r"\b(\d+)\s*BHK\b", re.IGNORECASE)
_SQFT_RE = re.compile(r"\b(\d+(?:\.\d+)?)\s*(?:sq\.?\s*ft\.?|sqft|sft)\b", re.IGNORECASE)
_SQYD_RE = re.compile(r"\b(\d+(?:\.\d+)?)\s*(?:sq\.?\s*yds?\.?|sqyd)\b", re.IGNORECASE)
_TIME_RE = re.compile(r"\b(\d{1,2}):(\d{2})\s*(AM|PM)\b", re.IGNORECASE)
_PERCENT_RE = re.compile(r"(\d+(?:\.\d+)?)\s*%")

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


_UNIT_TO_TELUGU = {
    "cr": "కోట్లు",
    "crore": "కోట్లు",
    "crores": "కోట్లు",
    "lakh": "లక్షలు",
    "lakhs": "లక్షలు",
    "lac": "లక్షలు",
    "lacs": "లక్షలు",
    "లక్షలు": "లక్షలు",
    "కోట్లు": "కోట్లు",
    "కోటి": "కోటి",
}


class SpeechChunker:
    """
    Incrementally buffers streamed LLM tokens and emits complete speech-ready chunks
    at safe sentence/clause boundaries without breaking numbers or expressions.
    """

    def __init__(self, min_clause_chars: int = 45) -> None:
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
            break

        return chunks

    def flush(self) -> Optional[str]:
        """Flushes any remaining buffered text when the LLM stream completes."""
        remaining = self._buffer.strip()
        self._buffer = ""
        return remaining if remaining else None


class OutputNormalizer:
    """
    Normalizes complete LLM text chunks into clean spoken Telugu/Tenglish for TTS.
    """

    def normalize(self, text: str) -> str:
        """Converts written numbers, currency, units, times, and markdown for speech."""
        if not text:
            return ""

        out = _MARKDOWN_RE.sub("", text)

        # Strip commas inside numbers first (e.g. "1,450" -> "1450")
        while _COMMA_NUMBER_RE.search(out):
            out = _COMMA_NUMBER_RE.sub("", out)

        # Ranges with currency/units (e.g. "₹30-40 lakhs" -> "30 నుండి 40 లక్షలు")
        out = _RANGE_CURRENCY_RE.sub(self._replace_range, out)

        # Standalone currency/units with Cr / Lakhs / plain Rupees
        out = _RUPEE_CRORE_RE.sub(self._replace_crore, out)
        out = _RUPEE_LAKH_RE.sub(self._replace_lakh, out)
        out = _RUPEE_PLAIN_RE.sub(r"\1 రూపాయలు", out)

        # Standalone "₹ " left before Telugu unit (e.g. "₹ 30 లక్షలు" -> "30 లక్షలు")
        out = out.replace("₹", "")

        # Real-estate abbreviations & area units
        out = _BHK_RE.sub(r"\1 బీహెచ్‌కే", out)
        out = _SQFT_RE.sub(r"\1 స్క్వేర్ ఫీట్", out)
        out = _SQYD_RE.sub(r"\1 స్క్వేర్ యార్డ్స్", out)

        # Time & percentages
        out = _TIME_RE.sub(self._replace_time, out)
        out = _PERCENT_RE.sub(lambda m: f"{self._num_str_to_telugu(m.group(1), modifier=True)} శాతం", out)

        # Any remaining standalone numbers:
        # - 7+ digits (e.g. phone numbers) -> digit-by-digit Telugu
        # - Smaller integers -> natural Telugu words ("50" -> "యాభై", never "ఐదు సున్నా")
        out = re.sub(r"\b\d+\b", self._replace_plain_number, out)

        return re.sub(r"\s+", " ", out).strip()

    @staticmethod
    def _num_str_to_telugu(num_str: str, modifier: bool = False) -> str:
        if "." in num_str:
            left, right = num_str.split(".", 1)
            return f"{int_to_telugu(int(left))} పాయింట్ {digits_to_telugu(right)}"
        return int_to_telugu(int(num_str), modifier=modifier)

    @staticmethod
    def _replace_plain_number(match: re.Match[str]) -> str:
        raw = match.group(0)
        if len(raw) >= 7:
            return digits_to_telugu(raw)
        return int_to_telugu(int(raw))

    @staticmethod
    def _replace_crore(match: re.Match[str]) -> str:
        """Converts decimal crores (e.g. 1.25 Cr -> 'ఒక కోటి ఇరవై ఐదు లక్షలు') without decimals."""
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
        """Converts decimal lakhs (e.g. 1.5 lakhs -> 'ఒక లక్ష యాభై వేలు') without decimals."""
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
        telugu_unit = _UNIT_TO_TELUGU.get(unit.lower(), unit)
        low_te = OutputNormalizer._num_str_to_telugu(low, modifier=True)
        high_te = OutputNormalizer._num_str_to_telugu(high, modifier=True)
        return f"{low_te} నుండి {high_te} {telugu_unit}"

    @staticmethod
    def _replace_time(match: re.Match[str]) -> str:
        hour, minute, period = int(match.group(1)), int(match.group(2)), match.group(3).upper()
        telugu_period = "ఏఎం" if period == "AM" else "పీఎం"
        hour_te = int_to_telugu(hour)
        if minute == 0:
            return f"{hour_te} {telugu_period}"
        return f"{hour_te} {int_to_telugu(minute)} {telugu_period}"


async def stream_normalize_for_tts(
    text_stream: AsyncIterable[str],
    chunker: Optional[SpeechChunker] = None,
    normalizer: Optional[OutputNormalizer] = None,
) -> AsyncIterator[str]:
    """
    Async generator wrapping LiveKit's streamed LLM text for `Agent.tts_node`.
    Buffers tokens into safe chunks, normalizes each chunk for Telugu speech,
    and yields them incrementally without waiting for full LLM completion.
    """
    active_chunker = chunker or SpeechChunker()
    active_normalizer = normalizer or OutputNormalizer()

    async for token in text_stream:
        for chunk in active_chunker.feed(token):
            normalized = active_normalizer.normalize(chunk)
            if normalized:
                yield normalized + " "

    tail = active_chunker.flush()
    if tail:
        normalized_tail = active_normalizer.normalize(tail)
        if normalized_tail:
            yield normalized_tail
