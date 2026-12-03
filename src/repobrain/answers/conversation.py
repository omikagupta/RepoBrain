"""Bounded, client-supplied conversational retrieval hints."""

import re
from typing import Annotated, Self
from uuid import UUID

from pydantic import Field, StringConstraints, model_validator

from repobrain.answers.models import AnswerRequest
from repobrain.search.chunking import search_terms

Hint = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=256)
]
REFERENCE = re.compile(
    r"\b(it|its|this|that|they|them|these|those|above|previous)\b", re.I
)
FILLER = set(
    "what how why when where which who does do did is are was were can could the a an "
    "and or for to of in about explain tell me more show work works used use please "
    "function class module file code component defined imported located".split()
)


class ConversationRequest(AnswerRequest):
    snapshot_id: UUID = Field(strict=False)
    previous_questions: list[Hint] = Field(max_length=3)
    reference: Hint | None = None

    @model_validator(mode="after")
    def validate_hints(self) -> Self:
        for hint in [*self.previous_questions, self.reference or ""]:
            if "\x00" in hint:
                raise ValueError("Invalid conversation hint")
            hint.encode("utf-8")
        return self

    def queries(self) -> tuple[str, str]:
        if not self.reference and not (
            self.previous_questions and REFERENCE.search(self.question)
        ):
            return self.question, self.question
        topics = (
            [self.reference.removesuffix(".py").rsplit("/", 1)[-1]]
            if self.reference
            else []
        )
        topics.extend(reversed(self.previous_questions))
        for topic in topics:
            terms = list(
                dict.fromkeys(
                    term
                    for term in search_terms(topic)
                    if term not in FILLER and not REFERENCE.fullmatch(term)
                )
            )
            if terms:
                subject = " ".join(terms[:4])[:120]
                resolved = f"Regarding {subject}: {self.question}"
                return (
                    resolved if self.retrieval_mode == "vector" else subject
                ), resolved
        return self.question, self.question
