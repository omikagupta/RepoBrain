"""Persist only results produced and validated by the grounded answer service."""

from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from repobrain.answers.conversation import ConversationRequest
from repobrain.answers.models import AnswerResponse
from repobrain.answers.provider import json_bytes
from repobrain.answers.routes import answer_question
from repobrain.database.models import (
    ChatSession,
    Repository,
    RepositorySnapshot,
    WorkspaceSnapshot,
)
from repobrain.graph.exploration import ExplorationError, load_snapshot
from repobrain.graph.routes import Db
from repobrain.projects import Owner, workspace_for
from repobrain.search.routes import get_provider
from repobrain.tenancy import hidden

router = APIRouter(prefix="/api/v1/snapshots/{snapshot_id}/sessions", tags=["Sessions"])
library_router = APIRouter(prefix="/api/v1/session-library", tags=["Sessions"])
MAX_SESSIONS = 40
MAX_TURNS = 16
PAGE_SIZE = 10


class RenameSession(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=100, pattern=r"^[^\x00]+$")


class TurnRequest(ConversationRequest):
    request_id: UUID = Field(strict=False)
    revision: int = Field(ge=0, le=2147483646)
    replace_latest: bool = False


class SavedTurn(BaseModel):
    request: TurnRequest
    answer: AnswerResponse


class SessionCard(BaseModel):
    id: UUID
    title: str
    snapshot_id: UUID
    updated_at: datetime
    message_count: int
    pinned: bool
    archived: bool


class LibraryCard(SessionCard):
    repository: str
    commit_sha: str
    source_digest: str | None


class LibraryPage(BaseModel):
    items: list[LibraryCard]
    next_offset: int | None


class SessionPage(BaseModel):
    items: list[SessionCard]
    next_offset: int | None


class SessionDetail(SessionCard):
    revision: int
    turns: list[SavedTurn]


def card(chat: ChatSession) -> SessionCard:
    return SessionCard(
        id=chat.id,
        title=chat.title or "New conversation",
        snapshot_id=chat.snapshot_id,
        updated_at=chat.updated_at,
        message_count=2 * len(chat.turns),
        pinned=chat.pinned,
        archived=chat.archived,
    )


async def scoped_workspace(
    session: AsyncSession,
    request: Request,
    owner: UUID,
    snapshot_id: UUID,
    *,
    create: bool = False,
) -> UUID | None:
    hosted = request.app.state.tokens is not None
    workspace = await workspace_for(session, owner, create_local=create and not hosted)
    snapshot = await session.get(RepositorySnapshot, snapshot_id)
    if snapshot is None:
        raise hidden()
    if hosted and (
        workspace is None
        or snapshot.upload_workspace_id is not None
        or await session.get(WorkspaceSnapshot, (workspace.id, snapshot_id)) is None
    ):
        raise hidden()
    if snapshot.upload_workspace_id is not None and (
        workspace is None or workspace.id != snapshot.upload_workspace_id
    ):
        raise hidden()
    return workspace.id if workspace else None


async def owned_session(
    session: AsyncSession,
    request: Request,
    owner: UUID,
    snapshot_id: UUID,
    chat_id: UUID,
) -> ChatSession:
    workspace = await scoped_workspace(session, request, owner, snapshot_id)
    chat = await session.scalar(
        select(ChatSession)
        .where(
            ChatSession.workspace_id == workspace,
            ChatSession.snapshot_id == snapshot_id,
            ChatSession.id == chat_id,
        )
        .execution_options(populate_existing=True)
    )
    if chat is None:
        raise hidden()
    return chat


@router.get("")
async def list_sessions(
    snapshot_id: UUID,
    request: Request,
    owner: Owner,
    session: Db,
    offset: Annotated[int, Query(ge=0, le=MAX_SESSIONS)] = 0,
) -> SessionPage:
    workspace = await scoped_workspace(session, request, owner, snapshot_id)
    rows = (
        await session.execute(
            select(
                ChatSession.id,
                ChatSession.title,
                ChatSession.updated_at,
                func.jsonb_array_length(ChatSession.turns),
                ChatSession.pinned,
                ChatSession.archived,
            )
            .where(
                ChatSession.workspace_id == workspace,
                ChatSession.snapshot_id == snapshot_id,
                ChatSession.archived.is_(False),
            )
            .order_by(
                ChatSession.pinned.desc(), ChatSession.updated_at.desc(), ChatSession.id
            )
            .offset(offset)
            .limit(PAGE_SIZE + 1)
        )
    ).all()
    return SessionPage(
        items=[
            SessionCard(
                id=id_,
                title=title or "New conversation",
                snapshot_id=snapshot_id,
                updated_at=updated,
                message_count=count * 2,
                pinned=pinned,
                archived=archived,
            )
            for id_, title, updated, count, pinned, archived in rows[:PAGE_SIZE]
        ],
        next_offset=offset + PAGE_SIZE if len(rows) > PAGE_SIZE else None,
    )


@library_router.get("")
async def library(
    request: Request,
    owner: Owner,
    session: Db,
    q: Annotated[str, Query(max_length=100, pattern=r"^[^\x00]*$")] = "",
    repository: Annotated[str, Query(max_length=282, pattern=r"^[^\x00]*$")] = "",
    pinned: bool | None = None,
    archived: bool = False,
    sort: Literal["updated", "title"] = "updated",
    offset: Annotated[int, Query(ge=0, le=MAX_SESSIONS)] = 0,
) -> LibraryPage:
    workspace = await workspace_for(session, owner)
    if workspace is None:
        return LibraryPage(items=[], next_offset=None)
    snapshot = RepositorySnapshot
    chat = ChatSession
    name = func.concat(Repository.owner, "/", Repository.name)
    label = func.coalesce(chat.title, "New conversation")
    stmt = (
        select(
            chat.id,
            label,
            chat.snapshot_id,
            chat.updated_at,
            func.jsonb_array_length(chat.turns),
            chat.pinned,
            chat.archived,
            name,
            snapshot.commit_sha,
            snapshot.upload_workspace_id,
        )
        .join(snapshot, snapshot.id == chat.snapshot_id)
        .join(Repository, Repository.id == snapshot.repository_id)
        .where(chat.workspace_id == workspace.id, chat.archived == archived)
    )
    if request.app.state.tokens is not None:
        stmt = stmt.join(
            WorkspaceSnapshot,
            and_(
                WorkspaceSnapshot.workspace_id == workspace.id,
                WorkspaceSnapshot.snapshot_id == snapshot.id,
            ),
        ).where(snapshot.upload_workspace_id.is_(None))
    else:
        stmt = stmt.where(
            or_(
                snapshot.upload_workspace_id.is_(None),
                snapshot.upload_workspace_id == workspace.id,
            )
        )
    if repository:
        repository_filter = (
            snapshot.upload_workspace_id.is_not(None)
            if repository.lower() == "uploaded zip"
            else and_(
                snapshot.upload_workspace_id.is_(None),
                func.lower(name) == repository.lower(),
            )
        )
        stmt = stmt.where(repository_filter)
    if pinned is not None:
        stmt = stmt.where(chat.pinned == pinned)
    if q := q.strip():
        turns = func.jsonb_array_elements(chat.turns).column_valued(
            joins_implicitly=True
        )
        question = turns.op("->")("request").op("->>")("question")
        matches = (
            select(1)
            .where(func.lower(question).contains(q.lower(), autoescape=True))
            .correlate(chat)
        )
        stmt = stmt.where(
            or_(
                func.lower(label).contains(q.lower(), autoescape=True), matches.exists()
            )
        )
    order = func.lower(label).asc() if sort == "title" else chat.updated_at.desc()
    rows = (
        await session.execute(
            stmt.order_by(order, chat.id).offset(offset).limit(PAGE_SIZE + 1)
        )
    ).all()
    return LibraryPage(
        items=[
            LibraryCard(
                id=id_,
                title=title,
                snapshot_id=snapshot_id,
                updated_at=updated,
                message_count=count * 2,
                pinned=is_pinned,
                archived=is_archived,
                repository="Uploaded ZIP" if private else repo,
                commit_sha="" if private else sha,
                source_digest=sha if private else None,
            )
            for (
                id_,
                title,
                snapshot_id,
                updated,
                count,
                is_pinned,
                is_archived,
                repo,
                sha,
                private,
            ) in rows[:PAGE_SIZE]
        ],
        next_offset=offset + PAGE_SIZE if len(rows) > PAGE_SIZE else None,
    )


class Organization(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    action: Literal["pin", "archive"]
    value: bool


@router.post("/{chat_id}/organization")
async def organize(
    snapshot_id: UUID,
    chat_id: UUID,
    payload: Organization,
    request: Request,
    owner: Owner,
    session: Db,
) -> SessionCard:
    async with session.begin():
        chat = await owned_session(session, request, owner, snapshot_id, chat_id)
        if payload.action == "pin":
            chat.pinned = payload.value
        else:
            chat.archived = payload.value
        return card(chat)


@router.post("", status_code=201)
async def create_session(
    snapshot_id: UUID,
    request: Request,
    owner: Owner,
    session: Db,
) -> SessionCard:
    async with session.begin():
        workspace = await scoped_workspace(
            session, request, owner, snapshot_id, create=True
        )
        assert workspace is not None
        count = await session.scalar(
            select(func.count())
            .select_from(ChatSession)
            .where(ChatSession.workspace_id == workspace)
        )
        if count is not None and count >= MAX_SESSIONS:
            raise ExplorationError(
                409, "session_limit", "Workspace conversation limit reached"
            )
        chat = ChatSession(
            workspace_id=workspace,
            snapshot_id=snapshot_id,
            revision=0,
            turns=[],
            updated_at=datetime.now(UTC),
        )
        session.add(chat)
        await session.flush()
        return card(chat)


@router.get("/{chat_id}")
async def read_session(
    snapshot_id: UUID,
    chat_id: UUID,
    request: Request,
    owner: Owner,
    session: Db,
) -> SessionDetail:
    chat = await owned_session(session, request, owner, snapshot_id, chat_id)
    return SessionDetail(
        **card(chat).model_dump(),
        revision=chat.revision,
        turns=[SavedTurn.model_validate(turn) for turn in chat.turns],
    )


@router.post("/{chat_id}/title")
async def rename_session(
    snapshot_id: UUID,
    chat_id: UUID,
    payload: RenameSession,
    request: Request,
    owner: Owner,
    session: Db,
) -> SessionCard:
    async with session.begin():
        chat = await owned_session(session, request, owner, snapshot_id, chat_id)
        chat.title = payload.title
        chat.updated_at = datetime.now(UTC)
        return card(chat)


@router.delete("/{chat_id}", status_code=204)
async def delete_session(
    snapshot_id: UUID,
    chat_id: UUID,
    request: Request,
    owner: Owner,
    session: Db,
) -> Response:
    async with session.begin():
        chat = await owned_session(session, request, owner, snapshot_id, chat_id)
        await session.delete(chat)
    return Response(status_code=204)


def check_turn(chat: ChatSession, payload: TurnRequest) -> SavedTurn | None:
    for raw in chat.turns:
        previous = raw["request"]
        if isinstance(previous, dict) and previous.get("request_id") == str(
            payload.request_id
        ):
            saved = SavedTurn.model_validate(raw)
            if saved.request != payload:
                raise ExplorationError(409, "turn_conflict", "Request ID already used")
            return saved
    if chat.archived:
        raise ExplorationError(
            409, "session_archived", "Restore this conversation before sending."
        )
    if chat.revision != payload.revision or (payload.replace_latest and not chat.turns):
        raise ExplorationError(
            409, "turn_conflict", "Conversation changed. Reopen it before sending."
        )
    if not payload.replace_latest and len(chat.turns) >= MAX_TURNS:
        raise ExplorationError(
            409, "turn_limit", "Conversation is full. Start a new one."
        )
    return None


class TurnResult(BaseModel):
    revision: int
    answer: AnswerResponse


@router.post("/{chat_id}/turns")
async def create_turn(
    snapshot_id: UUID,
    chat_id: UUID,
    payload: TurnRequest,
    request: Request,
    owner: Owner,
    session: Db,
) -> TurnResult:
    if request.app.state.tokens is not None:
        raise ExplorationError(
            503,
            "generation_unavailable",
            "AI conversations are unavailable in this mode",
        )
    if payload.snapshot_id != snapshot_id:
        raise hidden()
    async with session.begin():
        chat = await owned_session(session, request, owner, snapshot_id, chat_id)
        snapshot = await load_snapshot(session, snapshot_id)
        if snapshot.identity.source_digest is not None:
            raise ExplorationError(
                403,
                "private_generation_disabled",
                "AI generation is unavailable for uploaded source",
            )
        if replay := check_turn(chat, payload):
            return TurnResult(revision=payload.revision + 1, answer=replay.answer)
    embedding = get_provider(request) if payload.retrieval_mode != "lexical" else None
    result = await answer_question(
        session,
        snapshot_id,
        payload,
        embedding,
        request.app.state.generation,
        conversation=payload if payload.previous_questions else None,
    )
    turn = SavedTurn(request=payload, answer=result).model_dump(mode="json")
    if len(json_bytes(turn)) > 96 * 1024:
        raise ExplorationError(
            422, "turn_too_large", "Answer exceeds the session storage limit"
        )
    async with session.begin():
        chat = await owned_session(session, request, owner, snapshot_id, chat_id)
        if replay := check_turn(chat, payload):
            return TurnResult(revision=payload.revision + 1, answer=replay.answer)
        turns = [
            *(chat.turns[:-1] if payload.replace_latest else chat.turns),
            turn,
        ]
        revision = await session.scalar(
            update(ChatSession)
            .where(ChatSession.id == chat.id, ChatSession.revision == payload.revision)
            .values(
                turns=turns,
                title=chat.title or " ".join(payload.question.split())[:100],
                revision=ChatSession.revision + 1,
                updated_at=datetime.now(UTC),
            )
            .returning(ChatSession.revision)
        )
        if revision is None:
            raise ExplorationError(
                409, "turn_conflict", "Conversation changed. Reopen it before sending."
            )
        return TurnResult(revision=revision, answer=result)
