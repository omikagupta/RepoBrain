from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert

from repobrain.database.models import (
    IngestionState,
    LearningProgress,
    RepositorySnapshot,
    SourceBookmark,
    SourceFile,
    WorkspaceSnapshot,
)
from repobrain.graph.exploration import ExplorationError, checked_path
from repobrain.graph.routes import Db
from repobrain.projects import Owner, workspace_for
from repobrain.tenancy import hidden

router = APIRouter(prefix="/api/v1/snapshots/{snapshot_id}/learning", tags=["Learning"])
Unit = Literal[
    "overview", "architecture", "entry", "dependencies", "files", "symbols", "flow"
]
Difficulty = Literal["beginner", "intermediate", "advanced"]
MAX_BOOKMARKS = 100


class Position(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["visit", "complete", "incomplete"]
    lesson: Unit
    difficulty: Difficulty


class Reset(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["reset"]


class Bookmark(BaseModel):
    model_config = ConfigDict(extra="forbid")
    path: str = Field(min_length=1, max_length=1024)
    line: int = Field(ge=1, le=1048576, strict=True)


class BookmarkChange(Bookmark):
    action: Literal["bookmark", "remove"]


Change = Annotated[Position | Reset | BookmarkChange, Field(discriminator="action")]


class LearningState(BaseModel):
    completed: list[Unit] = Field(default_factory=list)
    lesson: Unit = "overview"
    difficulty: Difficulty = "beginner"
    bookmarks: list[Bookmark] = Field(default_factory=list)


@router.get("")
async def get_learning(
    snapshot_id: UUID, request: Request, session: Db, owner: Owner
) -> LearningState:
    return await learning_state(snapshot_id, request, session, owner)


@router.post("")
async def change_learning(
    snapshot_id: UUID, request: Request, session: Db, owner: Owner, change: Change
) -> LearningState:
    return await learning_state(snapshot_id, request, session, owner, change)


async def learning_state(
    snapshot_id: UUID,
    request: Request,
    session: Db,
    owner: Owner,
    change: Change | None = None,
) -> LearningState:
    hosted = request.app.state.tokens is not None
    async with session.begin():
        workspace = await workspace_for(
            session, owner, create_local=not hosted and change is not None
        )
        snapshot = await session.get(
            RepositorySnapshot,
            snapshot_id,
            with_for_update={"read": True, "key_share": True} if change else None,
        )
        if snapshot is None:
            raise hidden()
        if hosted:
            if (
                workspace is None
                or snapshot.upload_workspace_id is not None
                or await session.get(WorkspaceSnapshot, (workspace.id, snapshot_id))
                is None
            ):
                raise hidden()
        elif snapshot.upload_workspace_id is not None and (
            workspace is None or workspace.id != snapshot.upload_workspace_id
        ):
            raise hidden()
        if snapshot.ingestion_state != IngestionState.COMPLETED:
            raise ExplorationError(
                409, "snapshot_incomplete", "Snapshot ingestion is incomplete"
            )
        if workspace is None:
            return LearningState()
        workspace_id = workspace.id
        progress = await session.get(LearningProgress, (workspace_id, snapshot_id))
        if isinstance(change, Reset) and progress is not None:
            await session.delete(progress)
            progress = None
        elif isinstance(change, Position):
            if progress is None:
                progress = LearningProgress(
                    workspace_id=workspace_id, snapshot_id=snapshot_id, completed=[]
                )
                session.add(progress)
            completed = set(progress.completed)
            if change.action == "complete":
                completed.add(change.lesson)
            elif change.action == "incomplete":
                completed.discard(change.lesson)
            progress.completed = sorted(completed)
            progress.lesson = change.lesson
            progress.difficulty = change.difficulty

        bookmarks = (
            select(SourceFile.path, SourceBookmark.line)
            .join(SourceBookmark, SourceBookmark.source_file_id == SourceFile.id)
            .where(
                SourceFile.snapshot_id == snapshot_id,
                SourceBookmark.workspace_id == workspace_id,
            )
        )
        if isinstance(change, BookmarkChange):
            path = checked_path(change.path)
            source = (
                await session.execute(
                    select(SourceFile.id, SourceFile.line_count).where(
                        SourceFile.snapshot_id == snapshot_id, SourceFile.path == path
                    )
                )
            ).one_or_none()
            if source is None:
                raise ExplorationError(404, "source_not_found", "Source file not found")
            file_id, line_count = source
            if change.line > line_count:
                raise ExplorationError(
                    422, "invalid_line_range", "Bookmark line is outside the file"
                )
            existing = await session.get(
                SourceBookmark, (workspace_id, file_id, change.line)
            )
            if change.action == "remove":
                if existing is not None:
                    await session.delete(existing)
            elif existing is None:
                count = await session.scalar(
                    select(func.count()).select_from(bookmarks.subquery())
                )
                if count is not None and count >= MAX_BOOKMARKS:
                    raise ExplorationError(
                        409, "bookmark_limit", "Snapshot bookmark limit reached"
                    )
                await session.execute(
                    insert(SourceBookmark)
                    .values(
                        workspace_id=workspace_id,
                        source_file_id=file_id,
                        line=change.line,
                    )
                    .on_conflict_do_nothing()
                )
        await session.flush()
        state = LearningState(
            bookmarks=[
                Bookmark(path=path, line=line)
                for path, line in await session.execute(
                    bookmarks.order_by(SourceFile.path, SourceBookmark.line).limit(
                        MAX_BOOKMARKS
                    )
                )
            ]
        )
        if progress is not None:
            return LearningState.model_validate(
                {
                    "completed": progress.completed,
                    "lesson": progress.lesson,
                    "difficulty": progress.difficulty,
                    "bookmarks": state.bookmarks,
                }
            )
        return state
