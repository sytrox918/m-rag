"""Evidence validation is independent of the reranker's relevance scores."""
import json
import re

from rag.citations import citation_validator
from rag.prompts import VERIFY_PROMPT
from rag.schemas import Verification
from services.ollama_service import ollama


# Some small models cite an irrelevant passage merely to say it lacks an
# answer. Never present those meta-statements as positively grounded claims.
MISSING = re.compile(
    r"\b(?:not (?:explicitly |directly )?(?:mentioned|specified|stated|provided|given|covered|"
    r"found|included|available|addressed|discussed)|"
    r"(?:does|do|did) not (?:mention|specify|provide|state|contain|include|address)|"
    r"no (?:relevant )?information|insufficient (?:information|evidence)|"
    r"cannot be determined|not enough (?:information|evidence))\b", re.I)


class GroundingChecker:
    def verify(self, question, context, draft, docs):
        claims = citation_validator.validate([c.model_dump() for c in draft.claims], docs)
        unique = {c["text"].strip().casefold(): c for c in claims
                  if c["text"].strip() and not MISSING.search(c["text"])}
        if not unique:
            return "INSUFFICIENT", []
        numbered = dict(enumerate(unique.values(), 1))
        verdict = ollama.generate(VERIFY_PROMPT.format(
            question=question, evidence=context, claims=json.dumps(numbered, ensure_ascii=False)),
            Verification)
        verified = [dict(c, claim_id=str(i)) for i, c in numbered.items() if i in verdict.supported]
        if not verified or verdict.coverage == "INSUFFICIENT":
            return "INSUFFICIENT", []
        complete = len(verified) == len({c.text.strip().casefold() for c in draft.claims})
        return verdict.coverage if complete else "PARTIAL", verified


grounding_checker = GroundingChecker()
