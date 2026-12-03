from time import perf_counter
from uuid import UUID

from fastapi import APIRouter, Request
from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from repobrain.answers.conversation import ConversationRequest
from repobrain.answers.evidence import (
    MAX_CANDIDATES,
    build_context,
    materialize,
    validate_citations,
)
from repobrain.answers.learning import LessonRequest, validate_lesson
from repobrain.answers.models import (
    AnswerRequest,
    AnswerResponse,
    Draft,
    RetrievalPolicy,
)
from repobrain.answers.provider import (
    MAX_OUTPUT_BYTES,
    PROMPT_VERSION,
    Generation,
    GenerationInput,
    invalid_output,
)
from repobrain.answers.understanding import QUESTION, explanation_evidence
from repobrain.graph.exploration import ExplorationError, Identity, load_snapshot
from repobrain.graph.routes import Db
from repobrain.ingestion.routes import ErrorEnvelope
from repobrain.search.embedding import EmbeddingProvider
from repobrain.search.graph_enhanced import GraphSearchResponse, graph_search
from repobrain.search.hybrid import HybridResponse, hybrid_search
from repobrain.search.routes import get_provider
from repobrain.search.service import SearchResponse, lexical_search
from repobrain.search.vector import VectorResponse, vector_search

router = APIRouter(
    prefix="/api/v1/snapshots/{snapshot_id}",
    tags=["Answers"],
    responses={
        code: {"model": ErrorEnvelope} for code in (404, 409, 422, 500, 502, 503, 504)
    },
)


@router.post(
    "/answer", summary="Generate a structured answer from pinned source evidence"
)
async def answer(
    snapshot_id: UUID, payload: AnswerRequest, session: Db, request: Request
) -> AnswerResponse:
    if request.app.state.tokens is not None:
        raise ExplorationError(
            503, "generation_unavailable", "AI answers are disabled in hosted mode"
        )
    mode = payload.retrieval_mode
    embedding = get_provider(request) if mode != "lexical" else None
    return await answer_question(
        session, snapshot_id, payload, embedding, request.app.state.generation
    )


async def answer_question(
    session: AsyncSession,
    snapshot_id: UUID,
    payload: AnswerRequest,
    embedding: EmbeddingProvider | None,
    generation: Generation,
    *,
    project_explanation: bool = False,
    lesson: LessonRequest | None = None,
    conversation: ConversationRequest | None = None,
) -> AnswerResponse:
    started = perf_counter()
    mode, question = payload.retrieval_mode, payload.question
    generation.check_question(question)
    retrieval_query, generation_question = (
        conversation.queries() if conversation else (question, question)
    )
    if conversation:
        generation.check_question(generation_question)
        snapshot = await load_snapshot(session, snapshot_id)
        if snapshot.identity.source_digest is not None:
            raise ExplorationError(
                403,
                "private_generation_disabled",
                "AI generation is unavailable for uploaded source",
            )
        await session.rollback()
    results: SearchResponse | VectorResponse | HybridResponse | GraphSearchResponse
    if mode == "lexical":
        await session.execute(
            text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        )
        results = (
            await explanation_evidence(
                session, snapshot_id, lesson.unit if lesson else None
            )
            if project_explanation or lesson is not None
            else await lexical_search(
                session, snapshot_id, retrieval_query, MAX_CANDIDATES
            )
        )
    else:
        assert embedding is not None
        if mode == "vector":
            results = await vector_search(
                session, snapshot_id, retrieval_query, MAX_CANDIDATES, embedding
            )
        elif mode == "hybrid":
            results = await hybrid_search(
                session, snapshot_id, retrieval_query, MAX_CANDIDATES, embedding
            )
        else:
            results = await graph_search(
                session, snapshot_id, retrieval_query, MAX_CANDIDATES, embedding
            )
    if results.source_digest is not None:
        raise ExplorationError(
            403,
            "private_generation_disabled",
            "AI generation is unavailable for uploaded source",
        )
    identity = Identity(
        snapshot_id=results.snapshot_id,
        repository=results.repository,
        commit_sha=results.commit_sha,
    )
    policy = RetrievalPolicy(
        mode=mode,
        chunking_version=results.chunking_version,
        vector_version=results.vector_version
        if not isinstance(results, SearchResponse)
        else None,
        embedding_model=results.model
        if not isinstance(results, SearchResponse)
        else None,
        fusion=results.fusion
        if isinstance(results, (HybridResponse, GraphSearchResponse))
        else None,
        expansion=results.expansion
        if isinstance(results, GraphSearchResponse)
        else None,
    )
    context = build_context(
        await materialize(session, identity, results.chunking_version, results.results)
    )
    await session.rollback()
    retrieval_ms = (perf_counter() - started) * 1000

    generator = None
    generation_ms = None
    usage = None
    if context.evidence:
        generation_started = perf_counter()
        generated = await generation.generate(
            GenerationInput(
                generation_question, context.serialized, lesson=lesson is not None
            )
        )
        generation_ms = (perf_counter() - generation_started) * 1000
        assert generation.provider is not None
        generator = generation.provider.identity
        usage = generated.usage
        try:
            if len(generated.text.encode("utf-8")) > MAX_OUTPUT_BYTES:
                raise invalid_output()
            draft = Draft.model_validate_json(generated.text)
            if lesson is not None:
                validate_lesson(draft)
        except (ValidationError, ValueError, RecursionError):
            raise invalid_output() from None
    else:
        draft = Draft(
            status="insufficient_evidence",
            claims=[],
            limitations=["No retrieved source evidence fit the answer context."],
        )
    claims, citations = validate_citations(draft, context, identity)
    response = AnswerResponse(
        **identity.model_dump(),
        question=question,
        retrieval=policy,
        generator=generator,
        prompt_version="grounded-lesson-v1" if lesson else PROMPT_VERSION,
        status=draft.status,
        claims=claims,
        citations=citations,
        limitations=draft.limitations,
        citation_status="structurally_valid" if citations else "not_applicable",
        retrieved_count=len(results.results),
        included_evidence_count=len(context.evidence),
        context_truncated=context.truncated,
        evidence_bytes=len(context.serialized),
        retrieval_ms=retrieval_ms,
        generation_ms=generation_ms,
        total_ms=(perf_counter() - started) * 1000,
        usage=usage,
    )
    generation.check_public_response(response.model_dump(mode="json"))
    return response


@router.post("/conversation/answer", summary="Answer a snapshot-scoped follow-up")
async def follow_up(
    snapshot_id: UUID, payload: ConversationRequest, session: Db, request: Request
) -> AnswerResponse:
    if (
        request.app.state.tokens is not None
        or request.headers.get("x-repobrain-demo") == "1"
    ):
        raise ExplorationError(
            503,
            "generation_unavailable",
            "AI conversations are unavailable in this mode",
        )
    if payload.snapshot_id != snapshot_id:
        raise ExplorationError(
            422,
            "conversation_snapshot_mismatch",
            "Conversation belongs to another snapshot",
        )
    embedding = get_provider(request) if payload.retrieval_mode != "lexical" else None
    return await answer_question(
        session,
        snapshot_id,
        payload,
        embedding,
        request.app.state.generation,
        conversation=payload,
    )


@router.post("/understanding/explanation", summary="Explain a prepared public project")
async def explain_project(
    snapshot_id: UUID, session: Db, request: Request
) -> AnswerResponse:
    if (
        request.app.state.tokens is not None
        or request.headers.get("x-repobrain-demo") == "1"
    ):
        raise ExplorationError(
            503, "generation_unavailable", "AI explanations are disabled in hosted mode"
        )
    return await answer_question(
        session,
        snapshot_id,
        AnswerRequest(question=QUESTION, retrieval_mode="lexical"),
        None,
        request.app.state.generation,
        project_explanation=True,
    )


@router.post("/learning/generate", summary="Generate a cited repository lesson")
async def generate_lesson(
    snapshot_id: UUID, payload: LessonRequest, session: Db, request: Request
) -> AnswerResponse:
    if (
        request.app.state.tokens is not None
        or request.headers.get("x-repobrain-demo") == "1"
    ):
        raise ExplorationError(
            503, "generation_unavailable", "AI lessons are unavailable in this mode"
        )
    return await answer_question(
        session,
        snapshot_id,
        AnswerRequest(question=payload.question(), retrieval_mode="lexical"),
        None,
        request.app.state.generation,
        lesson=payload,
    )
