from typing import Literal

from pydantic import BaseModel, ConfigDict

from repobrain.answers.models import Draft
from repobrain.answers.provider import invalid_output


class LessonRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    unit: Literal[
        "overview", "architecture", "entry", "dependencies", "files", "symbols", "flow"
    ]
    difficulty: Literal["beginner", "intermediate", "advanced"]

    def question(self) -> str:
        topics = {
            "overview": "project overview",
            "architecture": "architecture",
            "entry": "entry points",
            "dependencies": "modules and dependencies",
            "files": "important files",
            "symbols": "classes and functions",
            "flow": "inferred execution flow",
        }
        guidance = {
            "beginner": "Explain fundamentals in simple language and define jargon.",
            "intermediate": "Explain implementation and component interactions.",
            "advanced": "Analyze architectural decisions, trade-offs and limitations.",
        }
        return (
            f"Teach {topics[self.unit]} at {self.difficulty} level. "
            f"{guidance[self.difficulty]}"
        )


def validate_lesson(draft: Draft) -> None:
    if draft.status == "insufficient_evidence":
        return
    if len(draft.claims) != 10:
        raise invalid_output()
    for index, claim in enumerate(draft.claims[5:]):
        question, separator, answer = claim.text.partition(" || ")
        if not question.rstrip().endswith("?"):
            raise invalid_output()
        if index >= 3:
            if not separator or not answer.strip() or " || " in answer:
                raise invalid_output()
        elif separator:
            raise invalid_output()
