# ==============================================================================
# pipeline/policy.py — The Decision Maker (What should the agent say next?)
#
# IN SIMPLE WORDS:
# When the customer answers a question, this file decides what to say in response:
# 1. Did the customer say "stop calling" / "not interested"?
#    -> Say polite goodbye and hang up.
# 2. Did we fail to understand the budget or location?
#    -> Politely ask them to clarify (e.g. "Sorry, could you repeat the budget?").
# 3. What piece of information are we still missing?
#    - Do we need Location? -> Ask: "మీరు ఏ ప్రాంతంలో ఇల్లు వెతుకుతున్నారు?"
#    - Do we need Budget?   -> Ask: "మీ బడ్జెట్ ఎంత? (50 లక్షలు, 1 కోటి?)"
#    - Do we need Property? -> Ask: "ఫ్లాట్ లేదా విల్లా?"
#    - Do we have everything? -> Say: "ధన్యవాదాలు! మా ఏజెంట్ మిమ్మల్ని సంప్రదిస్తారు."
#
# Fast Response Trick (PYTHON_DIRECT vs LLM_GENERATE):
# For standard step-by-step questions, we reply instantly with Python templates
# without waiting for OpenRouter/Groq!
# We only call the AI when the user asks an unexpected, open-ended question.
# ==============================================================================

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from enum import Enum, auto
from typing import Optional
import structlog

from core.session import ConversationSession, AgentFacts
from pipeline.normalizer import is_consent_question

log = structlog.get_logger(__name__)

# Safety net: if the same field is asked this many times without a usable
# answer, skip it and continue the qualification instead of looping forever.
# The LLM extractor should make this rare; it exists for noisy phone audio.
MAX_FIELD_CLARIFICATIONS = max(
    1, int(os.environ.get("MAX_FIELD_CLARIFICATIONS", "3"))
)

# A plain "yes" / "no" is a valid answer to a yes-no qualification question.
# The LLM extractor sometimes returns nothing for short answers ("అవును"),
# which used to burn all clarification attempts and end the call early.
_YES_NO_QUESTION_RE = re.compile(
    r"(ఉన్నారా|ఉందా|కలిగి|అవునా|కావాలా|సిద్ధమా|అంగీకరిస్తున్నారా|ఇష్టమా)\s*[?？]?\s*$"
)
_YES_TOKENS = {
    "అవును", "ఔను", "అవునండి", "అవును", "అవున", "yes", "yeah", "yep",
    "correct", "true", "definitely", "sure",
}
_NO_TOKENS = {"లేదు", "లేదండి", "కాదు", "కాదండి", "no", "nope", "false", "never"}


def implied_yes_no_answer(session: ConversationSession, field: str) -> Optional[str]:
    """Return "అవును"/"లేదు" when the caller's last turn is a plain yes/no.

    The check uses the question the agent actually asked (the LLM paraphrases
    the configured question), falling back to the configured wording. Only
    yes-no questions qualify, so a free-text field is never forced into a
    boolean.
    """
    question = (session.last_question or "").strip()
    if not question or not _YES_NO_QUESTION_RE.search(question):
        question = (session.field_question(field) or "").strip()
    if not question or not _YES_NO_QUESTION_RE.search(question):
        return None
    if not session.recent_turns:
        return None
    text = (session.recent_turns[-1].normalized_transcript or "").strip().lower()
    tokens = re.findall(r"[\w\u0C00-\u0C7F]+", text)
    if not tokens:
        return None
    if all(token in _YES_TOKENS for token in tokens):
        return "అవును"
    if all(token in _NO_TOKENS for token in tokens):
        return "లేదు"
    return None


# ------------------------------------------------------------------------------
# ResponseMode — How we create the answer
# ------------------------------------------------------------------------------
class ResponseMode(Enum):
    PYTHON_DIRECT = auto()   # Fixed template (zero delay, instant Telugu audio)
    LLM_GENERATE  = auto()   # Send to OpenRouter / Groq AI (for smart custom answers)


# ------------------------------------------------------------------------------
# PolicyDecision — The Result of the Decision Maker
# ------------------------------------------------------------------------------
@dataclass
class PolicyDecision:
    mode: ResponseMode                  # PYTHON_DIRECT or LLM_GENERATE
    direct_text: Optional[str] = None   # The Telugu text to speak (if PYTHON_DIRECT)
    llm_prompt: Optional[str] = None    # The prompt to send to the AI (if LLM_GENERATE)
    next_stage: Optional[str] = None    # The next step in the conversation


# ------------------------------------------------------------------------------
# Standard Telugu Question Scripts
# ------------------------------------------------------------------------------
_Q_LOCATION = (
    "మీరు ఏ ప్రాంతంలో ఇల్లు వెతుకుతున్నారు? "
    "ఉదాహరణకు — విజయవాడ, గుంటూరు, హైదరాబాద్?"
)
_Q_BUDGET = (
    "మీ బడ్జెట్ ఎంత? లక్షలలో చెప్పండి — "
    "ఉదాహరణకు '50 లక్షలు' లేదా '1 కోటి'."
)
_Q_PROPERTY_TYPE = (
    "మీకు ఏ రకమైన ఆస్తి కావాలి? "
    "ఫ్లాట్, విల్లా, ఇండిపెండెంట్ హౌస్, లేదా ప్లాట్?"
)
_Q_BEDROOMS = "మీకు ఎన్ని బెడ్‌రూమ్‌లు కావాలి? 2BHK, 3BHK?"
_Q_TIMELINE  = "మీరు ఎప్పటి లోపు కొనాలనుకుంటున్నారు?"
_Q_CONSENT   = (
    "మా ఏజెంట్ మీకు మళ్ళీ కాల్ చేసి వివరాలు అందించవచ్చా?"
)
_Q_CLARIFY_BUDGET = (
    "క్షమించండి — బడ్జెట్ సరిగ్గా అర్థం కాలేదు. "
    "మళ్ళీ చెప్పగలరా? ఉదాహరణకు '50 లక్షలు' లేదా '1.2 కోటి'."
)
_Q_CLARIFY_LOCATION = (
    "మీరు చెప్పిన ప్రాంతం సరిగ్గా అర్థం కాలేదు. "
    "దయచేసి మళ్ళీ చెప్పగలరా?"
)

_GOODBYE_OPT_OUT = (
    "అర్థమైంది. మీ సమయానికి ధన్యవాదాలు. మళ్ళీ అవసరమైతే తప్పకుండా సంప్రదించండి. నమస్కారం."
)
_GOODBYE_POLITE = (
    "ధన్యవాదాలు అండి. మళ్ళీ అవసరమైతే తప్పకుండా సంప్రదించండి. నమస్కారం."
)
_CONFIRM_HANDOFF = (
    "మీ వివరాలు నమోదు చేసాం. మా ఏజెంట్ త్వరలో మీకు సంప్రదిస్తారు. ధన్యవాదాలు!"
)

# Markers that mean the caller is asking US something, not answering.
_QUESTION_MARKERS = (
    "ఏమిటి", "ఏది", "ఎక్కడ", "ఎలా", "ఎందుకు", "ఉన్నాయా",
    "what", "which", "where", "how", "why", "who", "tell me", "explain",
    "is there", "are there", "do you", "could you", "would you", "have you",
)


def is_customer_question(text: str) -> bool:
    """True when the caller is asking a question rather than giving an answer."""
    lowered = (text or "").lower()
    return "?" in lowered or any(marker in lowered for marker in _QUESTION_MARKERS)


# ------------------------------------------------------------------------------
# PolicySelector Class
# ------------------------------------------------------------------------------
class PolicySelector:
    """
    Evaluates current call state and selects the next question or response.
    """

    # The step-by-step order in which we collect information from the customer
    FACT_COLLECTION_ORDER = [
        "location",
        "budget_rupees",
        "property_type",
        "bedrooms",
        "timeline",
        "consent",
    ]

    def select(
        self,
        session: ConversationSession,
        extraction,
    ) -> PolicyDecision:
        """
        Calculates the best next move for this turn.
        
        session: Current call state and notepad.
        extraction: Facts extracted from the caller's last sentence.
        """
        facts = session.facts

        # Rule 1: Opt-Out Check (Caller said "Stop calling me" or "Not interested")
        if extraction.opted_out or facts.opted_out:
            log.info("policy.opted_out")
            return PolicyDecision(
                mode=ResponseMode.PYTHON_DIRECT,
                direct_text=_GOODBYE_OPT_OUT,
                next_stage="ended",
            )

        # Rule 1b: Explicit Goodbye Check (Caller said "bye" / "బై" / "goodbye").
        # pending_goodbye can be set asynchronously by LLM extraction.
        if getattr(extraction, "goodbye", None) or session.pending_goodbye:
            log.info("policy.caller_goodbye", from_llm=session.pending_goodbye)
            return PolicyDecision(
                mode=ResponseMode.PYTHON_DIRECT,
                direct_text=_GOODBYE_POLITE,
                next_stage="ended",
            )

        if session.custom_mode:
            return self._select_custom(session, extraction)

        # Rule 2: Save any newly mentioned facts to session
        self._apply_extraction(session, extraction)

        # Rule 2b: Question Detection (Did the caller ask an open-ended question?)
        # If the caller is asking something (e.g., "Which areas are good?", "Do you have flats?"),
        # we delegate to OpenRouter LLM to answer naturally rather than rigidly pushing the script.
        # This must run BEFORE the loop counter: a caller asking a question has not
        # failed to answer the pending slot.
        user_query = ""
        if session.recent_turns:
            user_query = session.recent_turns[-1].normalized_transcript.lower()

        if is_customer_question(user_query):
            log.info("policy.customer_question_detected", query=user_query[:50])
            return PolicyDecision(
                mode=ResponseMode.LLM_GENERATE,
                llm_prompt=self._build_llm_prompt(session),
                next_stage=session.stage,
            )

        # Rule 2c: Loop protection. The field we asked last turn is still
        # missing? Count the attempt, and after the cap skip it so the call
        # cannot get stuck repeating the same question.
        asked_field = session.next_missing_field
        if asked_field:
            if getattr(extraction, asked_field, None) is not None:
                session.reset_field_attempts(asked_field)
            else:
                attempts = session.register_field_attempt(asked_field)
                log.info(
                    "policy.field_attempt",
                    field=asked_field,
                    attempts=attempts,
                    cap=MAX_FIELD_CLARIFICATIONS,
                )
                if attempts >= MAX_FIELD_CLARIFICATIONS:
                    session.skip_field(asked_field)

        # Any other field the caller volunteered on this turn resets its own
        # retry counter (e.g. they answered BHK while we were asking budget).
        for field in self.FACT_COLLECTION_ORDER:
            if getattr(extraction, field, None) is not None:
                session.reset_field_attempts(field)

        # Rule 3: Clarify an unrecognized answer to the field currently being collected.
        # Recent turns contain caller transcripts, not agent speech; session.stage
        # is the reliable indicator of which qualification field is pending.
        if (
            extraction.budget_rupees is None
            and session.stage == "budget"
            and not session.is_field_skipped("budget_rupees")
        ):
            log.info("policy.clarify_budget")
            return PolicyDecision(
                mode=ResponseMode.PYTHON_DIRECT,
                direct_text=_Q_CLARIFY_BUDGET,
                next_stage="budget",
            )

        if (
            extraction.location is None
            and session.stage == "location"
            and not session.is_field_skipped("location")
        ):
            log.info("policy.clarify_location")
            return PolicyDecision(
                mode=ResponseMode.PYTHON_DIRECT,
                direct_text=_Q_CLARIFY_LOCATION,
                next_stage="location",
            )

        # Rule 4: Find the next missing question in our checklist
        next_field = self._next_missing_field(facts, session)

        if next_field is None:
            # All 6 questions answered! Wrap up and thank the customer
            log.info("policy.all_facts_collected")
            return PolicyDecision(
                mode=ResponseMode.PYTHON_DIRECT,
                direct_text=_CONFIRM_HANDOFF,
                next_stage="handoff",
            )

        # Rule 5: Ask the next question using our fixed template (fastest path)
        question = self._question_for_field(next_field)
        if question:
            log.info("policy.next_question", field=next_field)
            return PolicyDecision(
                mode=ResponseMode.PYTHON_DIRECT,
                direct_text=question,
                next_stage=next_field,
            )

        # Rule 6: Fallback to AI (OpenRouter / Groq) if the conversation went off-script
        log.info("policy.llm_fallback", stage=session.stage)
        return PolicyDecision(
            mode=ResponseMode.LLM_GENERATE,
            llm_prompt=self._build_llm_prompt(session),
            next_stage=session.stage,
        )

    # --------------------------------------------------------------------------
    # Generic per-agent field flow
    # --------------------------------------------------------------------------
    def _select_custom(self, session: ConversationSession, extraction) -> PolicyDecision:
        """Qualification flow driven by the agent's configured fields."""
        self._apply_custom_extraction(session, extraction)

        user_query = ""
        if session.recent_turns:
            user_query = session.recent_turns[-1].normalized_transcript.lower()

        if is_customer_question(user_query):
            log.info("policy.custom_customer_question", query=user_query[:50])
            return PolicyDecision(
                mode=ResponseMode.LLM_GENERATE,
                llm_prompt=self._build_llm_prompt(session),
                next_stage=session.stage,
            )

        asked_field = session.next_missing_field
        if asked_field:
            answered = (getattr(extraction, "custom_fields", None) or {}).get(asked_field)
            if answered is None:
                implied = implied_yes_no_answer(session, asked_field)
                if implied is not None:
                    log.info(
                        "policy.custom_implied_yes_no",
                        field=asked_field,
                        value=implied,
                    )
                    session.update_custom_fact(asked_field, implied)
                    answered = implied
            if answered is not None:
                session.reset_field_attempts(asked_field)
            else:
                attempts = session.register_field_attempt(asked_field)
                log.info(
                    "policy.custom_field_attempt",
                    field=asked_field,
                    attempts=attempts,
                    cap=MAX_FIELD_CLARIFICATIONS,
                )
                if attempts >= MAX_FIELD_CLARIFICATIONS:
                    session.skip_field(asked_field)

        for field, value in extraction.custom_fields.items():
            if value is not None:
                session.reset_field_attempts(field)

        missing = session.missing_custom_fields()
        if not missing:
            log.info("policy.custom_all_facts_collected")
            return PolicyDecision(
                mode=ResponseMode.PYTHON_DIRECT,
                direct_text=_CONFIRM_HANDOFF,
                next_stage="handoff",
            )

        next_field = missing[0]
        question = session.field_question(next_field)
        if question:
            log.info("policy.custom_next_question", field=next_field)
            return PolicyDecision(
                mode=ResponseMode.PYTHON_DIRECT,
                direct_text=question,
                next_stage=next_field,
            )

        # No fixed Telugu question was configured: let the LLM phrase it from
        # the dashboard prompt and the dynamic context.
        log.info("policy.custom_llm_question", field=next_field)
        return PolicyDecision(
            mode=ResponseMode.LLM_GENERATE,
            llm_prompt=self._build_llm_prompt(session),
            next_stage=next_field,
        )

    def _apply_custom_extraction(
        self,
        session: ConversationSession,
        extraction,
    ) -> None:
        for field, value in (getattr(extraction, "custom_fields", None) or {}).items():
            if value is not None:
                session.update_custom_fact(field, value)

    # --------------------------------------------------------------------------
    # Helpers
    # --------------------------------------------------------------------------
    def _apply_extraction(
        self,
        session: ConversationSession,
        extraction,
    ) -> None:
        """Saves newly extracted values to the session state."""
        if extraction.location is not None:
            session.update_fact("location", extraction.location)
        if extraction.budget_rupees is not None:
            session.update_fact("budget_rupees", extraction.budget_rupees)
        if extraction.property_type is not None:
            session.update_fact("property_type", extraction.property_type)
        if extraction.bedrooms is not None:
            session.update_fact("bedrooms", extraction.bedrooms)
        if getattr(extraction, "timeline", None) is not None:
            session.update_fact("timeline", extraction.timeline)

        # Consent must only be recorded when the agent actually asked the
        # consent question (or when correcting an existing consent value).
        # "yes" anywhere else is not consent to be contacted.
        consent_expected = (
            session.stage == "consent"
            or session.next_missing_field == "consent"
            or session.facts.consent is not None
        )
        if extraction.consent is not None and consent_expected:
            # A "yes" only counts if the question we actually asked was about
            # being contacted. This prevents "yes" to "one month?" from being
            # stored as consent. A "no" is always safe to record.
            if (
                extraction.consent is True
                and not is_consent_question(session.last_question)
            ):
                log.warning(
                    "policy.consent_ignored_question_mismatch",
                    question_preview=(session.last_question or "")[:60],
                )
            else:
                session.update_fact("consent", extraction.consent)

        if extraction.opted_out:
            session.update_fact("opted_out", True)

    def _next_missing_field(
        self,
        facts: AgentFacts,
        session: Optional[ConversationSession] = None,
    ) -> Optional[str]:
        """Scans the checklist for the first fact that is still None and not skipped."""
        for field in self.FACT_COLLECTION_ORDER:
            if session is not None and session.is_field_skipped(field):
                continue
            val = getattr(facts, field, None)
            if val is None:
                return field
        return None

    def _question_for_field(self, field: str) -> Optional[str]:
        """Returns the Telugu question text for a given field."""
        mapping = {
            "location":       _Q_LOCATION,
            "budget_rupees":  _Q_BUDGET,
            "property_type":  _Q_PROPERTY_TYPE,
            "bedrooms":       _Q_BEDROOMS,
            "timeline":       _Q_TIMELINE,
            "consent":        _Q_CONSENT,
        }
        return mapping.get(field)

    def _build_llm_prompt(self, session: ConversationSession) -> str:
        """Creates the prompt telling the AI who it is and what to say next."""
        ctx = session.to_context_dict()
        facts_str = "\n".join(
            f"  {ctx.get('field_labels', {}).get(k, k)}: {v}"
            for k, v in ctx["facts"].items()
            if v is not None
        )
        recent_str = "\n".join(
            f"  Turn {t['turn_id']}: {t['normalized']}"
            for t in ctx["recent_turns"][-3:]
        )

        if session.custom_mode:
            goal = ", ".join(session.field_label(field.key) for field in session.fields)
            return f"""You are a polite Telugu-speaking qualification agent.
Your goal is to collect: {goal}.
Always respond in Telugu. Be polite and concise. Never ask more than one question at a time.

Current facts collected:
{facts_str or "  (none yet)"}

Recent conversation:
{recent_str or "  (none)"}

Current stage: {ctx["stage"]}
Next missing field: {ctx["next_missing_field"] or "all collected"}

Respond with a single natural Telugu sentence to continue the conversation."""

        prompt = f"""You are a Telugu-speaking real-estate lead qualification agent.
Your goal is to collect: location, budget, property type, bedrooms, timeline, and consent.
Always respond in Telugu. Be polite and concise. Never ask more than one question at a time.

Current facts collected:
{facts_str or "  (none yet)"}

Recent conversation:
{recent_str or "  (none)"}

Current stage: {ctx["stage"]}
Next missing field: {ctx["next_missing_field"] or "all collected"}

Respond with a single natural Telugu sentence to continue the conversation."""
        return prompt
