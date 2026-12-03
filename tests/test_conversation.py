from uuid import uuid4

import pytest
from pydantic import ValidationError

from repobrain.answers.conversation import ConversationRequest


def test_follow_up_uses_prior_subject_and_explicit_reference() -> None:
    request = ConversationRequest(
        snapshot_id=uuid4(),
        question="How does it work?",
        previous_questions=["Where is Parser.parse defined?", "What about it?"],
        retrieval_mode="lexical",
    )
    assert request.queries() == (
        "parser.parse",
        "Regarding parser.parse: How does it work?",
    )
    request.reference = "src/reader.py"
    assert request.queries()[0] == "reader"
    request.retrieval_mode = "vector"
    assert request.queries()[0] == "Regarding reader: How does it work?"


def test_bounds_context_and_keeps_independent_questions_unchanged() -> None:
    question = "Explain parse"
    assert ConversationRequest(
        snapshot_id=uuid4(), question=question, previous_questions=["read_file"]
    ).queries() == (question, question)
    with pytest.raises(ValidationError):
        ConversationRequest(
            snapshot_id=uuid4(), question=question, previous_questions=["x" * 257]
        )
