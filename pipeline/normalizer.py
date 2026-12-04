# ==============================================================================
# pipeline/normalizer.py — The Text Cleaner & Fact Extractor
#
# IN SIMPLE WORDS:
# When a customer speaks in Telugu (or mixed Telugu-English / Tanglish), their words
# come out like: "నేను విజయవాడ లో 50 lakhs budget ఉంది" or "2bhk flat in vizag".
#
# This file does two big jobs:
# 1. Two-Buffer Safety:
#    It keeps the exact original Telugu text untouched (Raw Buffer).
#    It makes a separate cleaned copy for extracting information (Normalized Copy).
# 2. Fact Extraction:
#    - Understands Budgets: Converts "50 lakhs", "25 lacs", "1.5 crore",
#      "ఒక కోటి" (1 crore), or "ఇరవై లక్షలు" (20 lakhs) into exact Indian Rupees (₹).
#    - Understands Locations: Maps Telugu or casual city names like "విజయవాడ"
#      or "hyd" or "vizag" to standardized official names ("Vijayawada", "Hyderabad", "Visakhapatnam").
#    - Understands BHK: Extracts 2BHK, 3BHK, etc.
#    - Understands Opt-Outs: Catches phrases like "వద్దు" (no) or "stop calling me".
# ==============================================================================

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Optional
import structlog

from pipeline.number_parser import parse_indian_amount

log = structlog.get_logger(__name__)


# ------------------------------------------------------------------------------
# ExtractionResult — Container for Extracted Information
# ------------------------------------------------------------------------------
@dataclass
class ExtractionResult:
    """
    Stores all the details extracted from one spoken sentence.
    Any field that wasn't mentioned remains None (we never guess!).
    """
    budget_rupees: Optional[float] = None     # Price in rupees (e.g. 5000000.0)
    location: Optional[str] = None            # Canonical city name (e.g. "Vijayawada")
    property_type: Optional[str] = None       # "flat", "villa", "plot", etc.
    bedrooms: Optional[int] = None            # 2, 3, 4 bedrooms
    timeline: Optional[str] = None            # "immediate", "3_months", "1_year", etc.
    opted_out: Optional[bool] = None          # True if caller said "don't call" or "not interested"
    goodbye: Optional[bool] = None            # True if caller said "bye" / "బై" / "goodbye"
    consent: Optional[bool] = None            # True if caller agreed to WhatsApp / contact
    custom_fields: dict[str, object] = field(default_factory=dict)  # Per-agent qualification fields
    needs_clarification: list[str] = field(default_factory=list)  # Any vague fields
    source: str = "regex"                     # "regex" | "llm" | "merged" (for audit)


# ------------------------------------------------------------------------------
# Location Aliases — Telugu Script & Common Abbreviations
# ------------------------------------------------------------------------------
# Maps canonical official English city names to their Telugu script & casual nicknames
_LOCATION_ALIASES: dict[str, list[str]] = {
    "Vijayawada": ["vijayawada", "vijayavada", "vijywada", "విజయవాడ"],
    "Guntur":     ["guntur", "gunthur", "గుంటూరు"],
    "Hyderabad":  ["hyderabad", "hyd", "hyderbad", "హైదరాబాద్"],
    "Secunderabad": ["secunderabad", "secbad", "సికింద్రాబాద్"],
    "Amaravati":  ["amaravati", "amravati", "అమరావతి"],
    "Tirupati":   ["tirupati", "tirupathi", "తిరుపతి"],
    "Visakhapatnam": ["visakhapatnam", "vizag", "vishakhapatnam", "విశాఖపట్నం", "వైజాగ్", "విజాగ్", "విశాఖ"],
    "Rajahmundry": ["rajahmundry", "rajamahendravaram", "రాజమహేంద్రవరం"],
    "Nellore":    ["nellore", "నెల్లూరు"],
    "Kurnool":    ["kurnool", "కర్నూలు"],
    "Warangal":   ["warangal", "వరంగల్"],
    "Karimnagar": ["karimnagar", "కరీంనగర్"],
    "Nizamabad":  ["nizamabad", "నిజామాబాద్"],
    "Khammam":    ["khammam", "ఖమ్మం"],
    "Ongole":     ["ongole", "ఒంగోలు"],
    "Anantapur":  ["anantapur", "ananthapur", "అనంతపురం"],
    "Kadapa":     ["kadapa", "cuddapah", "కడప"],
    "Chittoor":   ["chittoor", "chittur", "చిత్తూరు"],
    "Eluru":      ["eluru", "ఏలూరు"],
    "Bhimavaram": ["bhimavaram", "భీమవరం"],
    "Kakinada":   ["kakinada", "కాకినాడ"],
    "Srikakulam": ["srikakulam", "శ్రీకాకుళం"],
    "Vizianagaram": ["vizianagaram", "vizayanagaram", "విజయనగరం"],
    "Mahbubnagar": ["mahbubnagar", "mahabubnagar", "మహబూబ్‌నగర్"],
    "Nalgonda":   ["nalgonda", "నల్గొండ"],
    "Medak":      ["medak", "మెదక్"],
    "Adilabad":   ["adilabad", "ఆదిలాబాద్"],
    "Siddipet":   ["siddipet", "సిద్దిపేట"],
    "Nandyal":    ["nandyal", "నంద్యాల"],
}

# Inverted dictionary so looking up "vizag" immediately returns "Visakhapatnam"
_ALIAS_TO_CANONICAL: dict[str, str] = {}
for canonical, aliases in _LOCATION_ALIASES.items():
    for alias in aliases:
        _ALIAS_TO_CANONICAL[alias.lower()] = canonical


# ------------------------------------------------------------------------------
# Telugu Number Words & Indian Currency Multipliers
# ------------------------------------------------------------------------------
# Telugu spoken numbers (e.g. "ఒక" = 1, "రెండు" = 2, "ఐదు" = 5, "ఇరవై" = 20)
_TELUGU_ONES: dict[str, int] = {
    "ఒక": 1, "ఒకటి": 1, "రెండు": 2, "మూడు": 3, "నాలుగు": 4,
    "ఐదు": 5, "ఆరు": 6, "ఏడు": 7, "ఎనిమిది": 8, "తొమ్మిది": 9,
    "పది": 10, "పదిహేను": 15, "ఇరవై": 20, "ముప్పై": 30,
    "నలభై": 40, "యాభై": 50, "అరవై": 60, "డెబ్బై": 70,
    "ఎనభై": 80, "తొంభై": 90,
}

# Indian currency units and their multiplier values in Rupees
_TELUGU_MULTIPLIERS: dict[str, float] = {
    "వేల": 1_000,
    "వేలు": 1_000,
    "లక్ష": 1_00_000,
    "లక్షలు": 1_00_000,
    "లాక్స్": 1_00_000,
    "లాక్": 1_00_000,
    "కోటి": 1_00_00_000,
    "కోట్లు": 1_00_00_000,
    "lakh": 1_00_000,
    "lakhs": 1_00_000,
    "lac": 1_00_000,
    "lacs": 1_00_000,
    "crore": 1_00_00_000,
    "crores": 1_00_00_000,
    "thousand": 1_000,
}

# Regular expression pattern to detect English amounts (e.g. "50 lakhs", "1.5 crore", "25 lacs")
_AMOUNT_PATTERN = re.compile(
    r"(\d+(?:\.\d+)?)\s*(?:lakh|lakhs|crore|crores|thousand|lacs?)",
    re.IGNORECASE,
)

# Arabic numerals followed by Telugu-script currency units, including common
# STT transliterations such as "లాక్స్".
_DIGIT_TELUGU_AMOUNT_PATTERN = re.compile(
    r"(\d+(?:\.\d+)?)\s*(లక్షలు|లక్ష|లాక్స్|లాక్|కోట్లు|కోటి|వేలు|వేల)"
)


# ------------------------------------------------------------------------------
# Property Types & Patterns
# ------------------------------------------------------------------------------
_PROPERTY_TYPES: dict[str, list[str]] = {
    "flat":             ["flat", "apartment", "ఫ్లాట్", "అపార్ట్‌మెంట్"],
    "villa":            ["villa", "విల్లా"],
    "independent_house": ["independent house", "individual house", "స్వతంత్ర ఇల్లు"],
    "plot":             ["plot", "land", "స్థలం", "ప్లాట్"],
    "gated_community":  ["gated community", "గేటెడ్ కమ్యూనిటీ"],
}
_PROP_ALIAS_MAP: dict[str, str] = {}
for canonical, aliases in _PROPERTY_TYPES.items():
    for a in aliases:
        _PROP_ALIAS_MAP[a.lower()] = canonical

# Regex pattern for bedroom count: e.g. "2bhk", "3 BHK", "4 bhk"
_BHK_PATTERN = re.compile(r"(\d)\s*bhk", re.IGNORECASE)

# ------------------------------------------------------------------------------
# Timeline aliases — "when do you want to buy?"
# ------------------------------------------------------------------------------
# Longest/most specific phrases must come first ("3 months" before "months").
_TIMELINE_ALIASES: list[tuple[str, list[str]]] = [
    ("immediate", ["immediately", "asap", "as soon as possible", "right now", "now itself",
                   "ఇప్పుడే", "వెంటనే", "తక్షణమే", "ఇప్పుడు"]),
    ("3_months",  ["3 months", "three months", "మూడు నెలలు", "మూడు నెలల్లో", "3 నెలలు", "3 నెలల్లో"]),
    ("6_months",  ["6 months", "six months", "ఆరు నెలలు", "ఆరు నెలల్లో", "6 నెలలు", "6 నెలల్లో"]),
    ("1_year",    ["1 year", "one year", "12 months", "ఒక సంవత్సరం", "సంవత్సరం", "సంవత్సరంలో", "ఏడాదిలో", "1 సంవత్సరం"]),
    ("1_month",   ["1 month", "one month", "30 days", "30 డేస్", "30 రోజులు",
                   "ఒక నెల", "ఒక నెలలో", "1 నెల", "1 నెలలో"]),
]

# Canonical values accepted from the regex extractor and the LLM extractor.
VALID_TIMELINES = {"immediate", "1_month", "3_months", "6_months", "1_year"}
VALID_PROPERTY_TYPES = {"flat", "villa", "independent_house", "plot", "gated_community"}


def canonicalize_location(value: str) -> Optional[str]:
    """Maps a city spelling/nickname to its canonical English name, or None."""
    if not value:
        return None
    cleaned = re.sub(r"\s+", " ", str(value)).strip().lower()
    if cleaned in _ALIAS_TO_CANONICAL:
        return _ALIAS_TO_CANONICAL[cleaned]

    # Try a whole-word alias first, then a substring (STT often adds suffixes).
    tokens = re.findall(r"[\w\u0C00-\u0C7F]+", cleaned)
    for token in tokens:
        if token in _ALIAS_TO_CANONICAL:
            return _ALIAS_TO_CANONICAL[token]
    for alias, canonical in _ALIAS_TO_CANONICAL.items():
        if len(alias) >= 4 and alias in cleaned:
            return canonical
    return None


def canonicalize_property_type(value: str) -> Optional[str]:
    """Maps a property synonym to flat/villa/independent_house/plot/gated_community."""
    if not value:
        return None
    cleaned = re.sub(r"\s+", " ", str(value)).strip().lower()
    if cleaned in VALID_PROPERTY_TYPES:
        return cleaned
    if cleaned in _PROP_ALIAS_MAP:
        return _PROP_ALIAS_MAP[cleaned]
    for alias, canonical in _PROP_ALIAS_MAP.items():
        if len(alias) >= 4 and alias in cleaned:
            return canonical
    return None


def canonicalize_timeline(value: str) -> Optional[str]:
    """Maps a timeline phrase to immediate / 1_month / 3_months / 6_months / 1_year."""
    if not value:
        return None
    cleaned = re.sub(r"\s+", " ", str(value)).strip().lower()
    if cleaned in VALID_TIMELINES:
        return cleaned
    for canonical, aliases in _TIMELINE_ALIASES:
        for alias in aliases:
            if alias.isascii():
                # Word boundaries prevent "now" matching "know" and
                # "1 month" matching "11 months".
                if re.search(rf"(?<!\w){re.escape(alias)}(?!\w)", cleaned):
                    return canonical
            elif alias in cleaned:
                return canonical
    return None

_CONSENT_QUESTION_MARKERS = (
    "call", "contact", "whatsapp", "phone",
    "సంప్రద", "కాల్", "ఫోన్",
)


def is_consent_question(text: str) -> bool:
    """True when the question is about contacting/calling the customer."""
    lowered = (text or "").lower()
    return any(marker in lowered for marker in _CONSENT_QUESTION_MARKERS)


def contains_phrase(text: str, phrase: str) -> bool:
    """ASCII phrases match as whole words; Telugu phrases match as substrings."""
    if not phrase:
        return False
    if phrase.isascii():
        return re.search(rf"(?<!\w){re.escape(phrase)}(?!\w)", text) is not None
    return phrase in text


# Words indicating customer agreement or disagreement. These are checked as
# whole words/phrases, never as substrings: "yes" must not match "yesterday",
# and "ha" (a filler) is deliberately NOT a "yes".
_YES_TOKENS = (
    "అవును", "అవునండి", "సరే", "తప్పకుండా",
    "yes", "yeah", "ok", "okay", "sure", "no problem",
)
_NO_TOKENS = ("వద్దు", "లేదు", "no", "nope", "not really")

# Opt-out is a legal/CRM action: it must be an EXPLICIT request, never a plain
# "no" or a stray word like "stop" (as in "near the bus stop").
OPT_OUT_PHRASES = (
    "stop calling", "stop calling me", "do not call", "don't call", "dont call",
    "not interested", "remove me", "remove my number", "unsubscribe",
    "cancel my number", "cancel my registration",
    "కాల్ చేయవద్దు", "కాల్ చేయకండి", "మళ్ళీ కాల్ చేయవద్దు",
    "ఆసక్తి లేదు", "ఆసక్తి లేదు అండి",
)
_GOODBYE_PATTERN = re.compile(
    r"(?:^|[\s,.!?])(bye(?:\s+bye)?|goodbye|good\s+bye|బై(?:\s+బై)?|ఉంటాను|ఉంటానండి|కాల్\s+కట్)(?=$|[\s,.!?])",
    re.IGNORECASE,
)


# ------------------------------------------------------------------------------
# Normalizer Class
# ------------------------------------------------------------------------------
class Normalizer:
    """
    Cleans transcript text and extracts real estate fields (budget, city, BHK, opt-out).
    """

    def process(self, stt_text: str) -> tuple[str, str]:
        """
        Takes raw spoken text from Soniox and returns two separate strings:
        (raw_text, normalized_text).
        
        raw_text: Original text, preserved forever for audit and legal compliance.
        normalized_text: Cleaned copy used for keyword & regex parsing.
        """
        raw_text = stt_text                     # Keep exact original untouched
        normalized_text = self._normalize(stt_text)

        log.debug(
            "normalizer.processed",
            raw_len=len(raw_text),
            normalized_len=len(normalized_text),
        )
        return raw_text, normalized_text

    def extract(
        self,
        normalized_text: str,
        expected_field: Optional[str] = None,
        use_stage_fallback: bool = True,
    ) -> ExtractionResult:
        """
        Extracts structured data (budget, city, bedrooms, opt-out) from the cleaned text.
        Only called AFTER the customer has finished speaking.

        expected_field: the slot the agent just asked about. It enables a very
        conservative stage-aware fallback (e.g. "3, 3." -> bedrooms=3) so a
        short answer cannot cause a clarification loop.
        """
        result = ExtractionResult()

        result.budget_rupees = self._extract_budget(normalized_text)
        result.location      = self._extract_location(normalized_text)
        result.property_type = self._extract_property_type(normalized_text)
        result.bedrooms      = self._extract_bedrooms(normalized_text)
        result.timeline      = self._extract_timeline(normalized_text)

        if (
            use_stage_fallback
            and result.bedrooms is None
            and expected_field == "bedrooms"
            and len(normalized_text.split()) <= 6
        ):
            # "3", "3, 3.", "3 bedrooms" after "how many bedrooms?".
            # Require either a pure number or an explicit bedroom word so
            # "3 years" is not misread as 3 bedrooms.
            pure_number = re.sub(r"[\s,.\-]+", "", normalized_text).isdigit()
            bedroom_word = re.search(
                r"bhk|bed\s*room|bedroom|బెడ్|రూమ్", normalized_text, re.IGNORECASE
            )
            if pure_number or bedroom_word:
                matches = set(
                    re.findall(r"(?<!\d)(10|[1-9])(?!\d)", normalized_text)
                )
                if len(matches) == 1:
                    result.bedrooms = int(next(iter(matches)))
                    log.info(
                        "normalizer.stage_fallback",
                        field="bedrooms",
                        value=result.bedrooms,
                    )

        budget_candidate = normalized_text.strip().strip(".,!? ")
        if (
            use_stage_fallback
            and result.budget_rupees is None
            and expected_field == "budget_rupees"
            and re.fullmatch(r"[\s,\d]+", budget_candidate) is not None
        ):
            # The budget question explicitly asks "in lakhs", so a PURE bare
            # number like "50" means 50 lakhs. Do not guess "1.5" or "2 years".
            matches = set(re.findall(r"(?<!\d)(\d{1,3})(?!\d)", budget_candidate))
            if len(matches) == 1:
                lakhs = int(next(iter(matches)))
                if 1 <= lakhs <= 999:
                    result.budget_rupees = float(lakhs * 100_000)
                    log.info(
                        "normalizer.stage_fallback",
                        field="budget_rupees",
                        value=result.budget_rupees,
                        interpreted_as="lakhs",
                    )
        result.opted_out     = self._detect_opt_out(normalized_text)
        result.goodbye       = self._detect_goodbye(normalized_text)
        # Consent is only meaningful when we actually asked the consent
        # question. Scanning every turn for "yes"/"no" produces false positives
        # ("yesterday...", "what is the budget", "no problem").
        if expected_field == "consent":
            result.consent = self._detect_consent(normalized_text)

        log.info(
            "normalizer.extraction_result",
            budget_rupees=result.budget_rupees,
            location=result.location,
            property_type=result.property_type,
            bedrooms=result.bedrooms,
            timeline=result.timeline,
            opted_out=result.opted_out,
            source=result.source,
        )
        return result

    # --------------------------------------------------------------------------
    # Private Cleaning & Extraction Helpers
    # --------------------------------------------------------------------------

    def _normalize(self, text: str) -> str:
        """Strips leading/trailing spaces and collapses double spaces."""
        normalized = text.strip()
        normalized = re.sub(r"\s+", " ", normalized)
        return normalized

    def _extract_budget(self, text: str) -> Optional[float]:
        """Parse explicit Indian currency expressions into rupees."""
        amount = parse_indian_amount(text)
        return float(amount) if amount is not None else None

    def _extract_location(self, text: str) -> Optional[str]:
        """Checks if any recognized city name or Telugu spelling is in the sentence."""
        canonical = canonicalize_location(text)
        if canonical:
            log.debug("normalizer.location_matched", canonical=canonical)
        return canonical

    def _extract_property_type(self, text: str) -> Optional[str]:
        """Checks for property words like 'flat', 'apartment', 'villa', or 'plot'."""
        return canonicalize_property_type(text)

    def _extract_bedrooms(self, text: str) -> Optional[int]:
        """Checks for '2bhk', '3 BHK', '4bhk' and returns the number 2, 3, or 4."""
        match = _BHK_PATTERN.search(text)
        if match:
            bedrooms = int(match.group(1))
            if 1 <= bedrooms <= 10:
                return bedrooms
        return None

    def _extract_timeline(self, text: str) -> Optional[str]:
        """Detects purchase timeline phrases in Telugu/English."""
        return canonicalize_timeline(text)

    def _detect_opt_out(self, text: str) -> Optional[bool]:
        """
        Detects an EXPLICIT opt-out. A plain "no"/"వద్దు" is not an opt-out, and
        "stop" alone is not either ("near the bus stop"). This prevents the agent
        from hanging up on a valid lead.
        """
        lower = text.lower()
        for phrase in OPT_OUT_PHRASES:
            if contains_phrase(lower, phrase):
                # Do not log the raw Telugu phrase: some Windows consoles use
                # cp1252 and would raise UnicodeEncodeError while logging.
                log.info(
                    "normalizer.opt_out_detected",
                    matched_phrase=phrase if phrase.isascii() else "telugu_opt_out",
                )
                return True
        return None

    def _detect_goodbye(self, text: str) -> Optional[bool]:
        """Detects explicit caller farewells such as 'bye', 'బై', or 'goodbye'."""
        match = _GOODBYE_PATTERN.search(text)
        if match:
            log.info("normalizer.goodbye_detected", matched=True)
            return True
        return None

    def _detect_consent(self, text: str) -> Optional[bool]:
        """Detects if caller agreed ('yes', 'ok', 'సరే') to proceed."""
        lower = text.lower()
        if self._detect_opt_out(text):
            return False
        # Check the explicit positive phrase first so "no problem" is yes.
        for token in _YES_TOKENS:
            if contains_phrase(lower, token):
                return True
        for token in _NO_TOKENS:
            if contains_phrase(lower, token):
                return False
        return None
