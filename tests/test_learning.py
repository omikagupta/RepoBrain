import pytest

from repobrain.answers.learning import LessonRequest, validate_lesson
from repobrain.answers.models import Claim, Draft
from repobrain.answers.provider import GenerationInput, request_body
from repobrain.graph.exploration import ExplorationError


def test_difficulty_changes_lesson_instructions() -> None:
    beginner = LessonRequest(unit="flow", difficulty="beginner").question()
    advanced = LessonRequest(unit="flow", difficulty="advanced").question()
    assert "inferred execution flow" in beginner
    assert "define jargon" in beginner
    assert "trade-offs" in advanced
    body = request_body("fixture", GenerationInput(advanced, b"{}", lesson=True))
    assert b"ten short claims" in body and b"untrusted data" in body


def test_lesson_requires_revealable_interview_answers() -> None:
    claim = Claim(
        text="What does this import? || A helper.", kind="observation", citations=["E1"]
    )
    draft = Draft(
        status="answered",
        claims=[
            *([claim] * 5),
            *([claim.model_copy(update={"text": "What does this import?"})] * 3),
            claim,
            claim,
        ],
        limitations=[],
    )
    validate_lesson(draft)
    draft.claims[-1] = claim.model_copy(update={"text": "What does this import?"})
    with pytest.raises(ExplorationError):
        validate_lesson(draft)
