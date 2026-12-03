"""Select canonical chunks for a repository-wide explanation."""

from uuid import UUID

from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer

from repobrain.database.models import RepositorySnapshot, SourceChunk, SourceFile
from repobrain.graph.exploration import ExplorationError, Identity
from repobrain.graph.understanding import Span, understand
from repobrain.search.service import Match, SearchResponse, lexical_index, make_match

QUESTION = (
    "Explain the project purpose, architecture, module responsibilities and "
    "interactions. Identify entry points and inferred execution flow. Give an "
    "ordered reading recommendation as an inference. State unknowns. Cite each claim."
)


async def explanation_evidence(
    session: AsyncSession, snapshot_id: UUID, unit: str | None = None
) -> SearchResponse:
    snapshot = await session.get(RepositorySnapshot, snapshot_id)
    if snapshot is not None and snapshot.upload_workspace_id is not None:
        raise ExplorationError(
            403,
            "private_generation_disabled",
            "AI generation is unavailable for uploaded source",
        )
    findings = await understand(session, snapshot_id, release_transaction=False)
    index = await lexical_index(session, snapshot_id)
    identity = Identity(
        snapshot_id=findings.snapshot_id,
        repository=findings.repository,
        commit_sha=findings.commit_sha,
    )
    # Prioritize repository descriptions, entry candidates, and import edges.
    # Keep one anchor per file so the context covers multiple components.
    anchors: dict[str, int] = {}
    preferred: list[Span] = []
    if unit in ("architecture", "dependencies", "flow"):
        preferred = [*findings.relationships, *findings.imports]
    elif unit in ("entry", "files"):
        preferred = [*findings.entry_candidates]
    elif unit == "symbols":
        preferred = [
            Span(path=symbol.path, line=symbol.start_line)
            for symbol in findings.symbols
            if symbol.start_line is not None
        ]
    for span in [
        *preferred,
        *findings.descriptions,
        *findings.entry_candidates,
        *findings.relationships,
    ]:
        anchors.setdefault(span.path, span.line)
    for path in findings.files:
        anchors.setdefault(path, 1)
    anchors = dict(list(anchors.items())[:16])
    predicates = [
        and_(
            SourceFile.path == path,
            SourceChunk.start_line <= line,
            SourceChunk.end_line >= line,
        )
        for path, line in anchors.items()
    ]
    matches: list[Match] = []
    if predicates:
        rows = await session.execute(
            select(SourceChunk, SourceFile.path)
            .options(defer(SourceChunk.token_text), defer(SourceChunk.search_vector))
            .join(
                SourceFile,
                and_(
                    SourceChunk.source_file_id == SourceFile.id,
                    SourceChunk.snapshot_id == SourceFile.snapshot_id,
                ),
            )
            .where(
                SourceChunk.snapshot_id == snapshot_id,
                SourceChunk.chunking_version == index.chunking_version,
                or_(*predicates),
            )
            .distinct(SourceFile.path)
            .order_by(SourceFile.path, SourceChunk.start_line, SourceChunk.stable_key)
        )
        by_path = {path: chunk for chunk, path in rows}
        for path in anchors:
            if path in by_path:
                matches.append(
                    make_match(identity, by_path[path], path, 0, len(matches) + 1)
                )
    return SearchResponse(
        snapshot_id=findings.snapshot_id,
        repository=findings.repository,
        commit_sha=findings.commit_sha,
        query=QUESTION,
        chunking_version=index.chunking_version,
        results=matches,
    )
