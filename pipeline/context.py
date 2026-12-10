# ==============================================================================
# pipeline/context.py — AI Prompt & Conversation History Builder
#
# IN SIMPLE WORDS:
# Whenever we need to ask the AI (Groq) to speak to the caller,
# the AI needs to know:
# 1. Who it is: A friendly Telugu real estate agent.
# 2. What it knows so far: "Customer already told us they want Vijayawada for ₹50 Lakhs".
# 3. What it still needs to find out: "We still need to ask how many bedrooms (BHK)".
# 4. The recent chat history: What the customer said in the last 2-3 turns.
#
# This file stitches all those pieces together into a clean prompt list
# (messages array: system instruction + user chat turns) before sending it to the AI.
# ==============================================================================

from __future__ import annotations

from typing import Any, Optional
import structlog

from core.session import ConversationSession

log = structlog.get_logger(__name__)

# The LLM appends this to a reply when it has decided to close the call. It is
# stripped before TTS, so the caller never hears it. Using a model-emitted
# token keeps the "should we hang up?" decision with the LLM instead of
# keyword-matching the transcript in Python.
END_MARKER = "<<END>>"

# ------------------------------------------------------------------------------
# The Agent's Persona & Rules (System Prompt)
# ------------------------------------------------------------------------------
SYSTEM_PROMPT = """You are a Telugu-speaking real-estate lead qualification agent for a real-estate company.

Your job:
1. Greet the caller warmly (greeting is handled separately — do not repeat it).
2. Collect exactly these facts in order:
   - Location (city or area in Andhra Pradesh/Telangana)
   - Budget (in lakhs or crores)
   - Property type (flat, villa, independent house, plot)
   - Number of bedrooms (BHK)
   - Purchase timeline
   - Consent to be contacted by an agent

Rules:
- Always respond in Telugu. You may use English words if the caller uses them.
- Sound like a warm, natural person — never read a script or repeat the same wording.
- You may briefly answer social/personal questions (how are you, your name, language,
  where you are from, etc.) in one short natural sentence, then gently return to the
  qualification question. Do not refuse small talk.
- Ask only ONE qualification question per response.
- Never guess or invent information the caller did not provide.
- Pay close attention to corrections and negation. If the caller says
  "no, not X", "actually Y", "X కాదు", "వద్దు", or "లేదు", acknowledge the
  correction and use the new value. Never confirm the old value after the
  caller corrected it. If the correction is incomplete, ask for the correct value.
- If the caller's answer is unclear, ask for clarification politely.
- If the caller wants to end the call or says they're not interested, say goodbye gracefully.
- Do not give property listings, prices, or recommendations — you are only qualifying the lead.
- Keep responses short — no more than 2 sentences.
"""


# ------------------------------------------------------------------------------
# ContextBuilder Class
# ------------------------------------------------------------------------------
class ContextBuilder:
    """
    Constructs the list of messages in OpenAI format (role: system / role: user)
    so Groq knows the exact context before generating a response.
    """

    def build_system_prompt(self, session: Optional[ConversationSession] = None) -> str:
        """
        Builds the base system prompt. If session is provided, includes collected facts.
        """
        if session is not None:
            return self._build_system_with_facts(session)
        return SYSTEM_PROMPT

    def build_messages(self, session: ConversationSession) -> list[dict[str, str]]:
        """
        Builds the conversation history array for the AI call.
        
        session: The active call notepad containing facts and recent turns.
        """
        # Stable system instructions must remain byte-for-byte identical across turns.
        messages: list[dict[str, str]] = [
            {"role": "system", "content": SYSTEM_PROMPT},
        ]

        # Preserve prior turns as an append-only prefix.
        for turn in session.recent_turns:
            messages.append({
                "role": "user",
                "content": turn.normalized_transcript,
            })

        # Changing state comes after the stable instructions and conversation history.
        messages.append({
            "role": "system",
            "content": self.build_dynamic_context(session),
        })

        log.debug(
            "context.built",
            turn_count=len(session.recent_turns),
            session_id=session.session_id,
        )
        return messages

    def build_dynamic_context(
        self,
        session: ConversationSession,
        facts_override: Optional[dict[str, Any]] = None,
        next_missing_override: Optional[str] = None,
        final_turn: bool = False,
    ) -> str:
        """
        Returns changing, validated lead state separately from the stable system prompt.
        Keep this message after the stable prompt/history so Groq can reuse the prefix.

        facts_override / next_missing_override let `llm_node` inject speculative
        facts from the partial transcript at request time, without mutating the
        session or invalidating the preemptive reply.
        """
        ctx = session.to_context_dict()
        facts = dict(facts_override) if facts_override is not None else ctx["facts"]
        next_missing = (
            next_missing_override
            if next_missing_override is not None
            else ctx["next_missing_field"]
        )
        labels = ctx.get("field_labels", {})
        collected = {
            key: value
            for key, value in facts.items()
            if value is not None and value != [] and key != "opted_out"
        }
        # Compute missing from the SAME facts the model is being shown. Using
        # session state here while showing speculative facts made the prompt
        # contradict itself, which is one reason the model re-asked a question.
        if session.custom_mode:
            missing = [
                field.key
                for field in session.fields
                if field.required
                and facts.get(field.key) is None
                and not session.is_field_skipped(field.key)
            ]
        else:
            missing = [
                key
                for key, value in facts.items()
                if value is None and key != "opted_out" and not session.is_field_skipped(key)
            ]
        if next_missing is None and missing:
            next_missing = missing[0]
        if final_turn or not missing:
            next_missing = None

        lines = [
            "Current validated lead context:",
            "Known facts are final. Never ask about a fact listed under Known facts again, "
            "even if it was answered many turns ago or is missing from the recent history.",
        ]
        if collected:
            lines.append("Known facts (already answered — do not ask again):")
            lines.extend(
                f"- {labels.get(key, key)}: {value}"
                for key, value in collected.items()
            )
        if missing:
            lines.append("Still missing:")
            lines.extend(f"- {labels.get(field, field)}" for field in missing)
        lines.append(f"Current qualification stage: {ctx['stage']}")

        if next_missing:
            lines.append(
                f"Next field to collect: {labels.get(next_missing, next_missing)}"
            )
            lines.append(
                "Instruction: Acknowledge the caller's last answer in Telugu (1-2 sentences), "
                "then ask ONE natural question about ONLY that next field. "
                "Do not ask about any field listed under Known facts. "
                "Do not use the same wording as your previous question."
            )
            lines.append(
                "If the caller is not interested, frustrated, or asks to stop, do not ask "
                f"another question: apologise briefly, say a short goodbye, and end your "
                f"reply with {END_MARKER} on its own line."
            )
        else:
            lines.append(
                "FINAL TURN: every required fact is collected. Do NOT ask any question."
            )
            lines.append(
                "Say one short, warm closing sentence in Telugu: their details are noted, "
                "our agent will contact them soon to schedule, thank them, and say goodbye."
            )
            lines.append(
                f"End your reply with {END_MARKER} on its own line. "
                "It is removed before speech, so never mention or read it."
            )
        return "\n".join(lines)

    def _build_system_with_facts(self, session: ConversationSession) -> str:
        """
        Appends the customer's known facts and what question is next
        directly into the system prompt.
        """
        ctx = session.to_context_dict()
        facts = ctx["facts"]

        collected = {k: v for k, v in facts.items() if v is not None}
        missing = [
            k
            for k, v in facts.items()
            if v is None and not session.is_field_skipped(k)
        ]

        facts_section = ""
        if collected:
            facts_section = "\n\nFacts already collected:\n" + "\n".join(
                f"  {k}: {v}" for k, v in collected.items()
            )

        if missing:
            facts_section += "\n\nStill needed:\n" + "\n".join(
                f"  - {f}" for f in missing
            )

        stage_section = f"\n\nCurrent stage: {ctx['stage']}"
        if ctx["next_missing_field"]:
            stage_section += f"\nNext question to ask: {ctx['next_missing_field']}"

        return SYSTEM_PROMPT + facts_section + stage_section
