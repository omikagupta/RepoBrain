"""Durable, fenced orchestration for public repository preparation."""

import asyncio
import logging
from datetime import timedelta
from uuid import UUID, uuid4

from sqlalchemy import func, or_, select, text

from repobrain.database.models import (
    IngestionState,
    Project,
    ProjectJob,
    Workspace,
    WorkspaceSnapshot,
)
from repobrain.graph.exploration import ExplorationError
from repobrain.graph.service import analyze_snapshot
from repobrain.ingestion.github import IngestionError
from repobrain.ingestion.service import IngestionService
from repobrain.search.service import build_index

logger = logging.getLogger(__name__)
ACTIVE = ("queued", "ingesting", "analyzing", "indexing")
LEASE = timedelta(minutes=10)


class Superseded(Exception):
    pass


class ProjectWorker:
    def __init__(self, ingestion: IngestionService) -> None:
        self.ingestion = ingestion
        self.sessions = ingestion.sessions
        self.hosted = ingestion.settings.deployment_mode == "hosted"

    async def claim(self) -> tuple[UUID, UUID] | None:
        async with self.sessions.begin() as session:
            await session.execute(
                text("SELECT pg_advisory_xact_lock(791279510126712045)")
            )
            now = await session.scalar(select(func.statement_timestamp()))
            if await session.scalar(
                select(ProjectJob.project_id)
                .where(ProjectJob.lease_until > now)
                .limit(1)
            ):
                return None
            job = await session.scalar(
                select(ProjectJob)
                .where(
                    ProjectJob.state.in_(ACTIVE),
                    or_(
                        ProjectJob.lease_until.is_(None), ProjectJob.lease_until <= now
                    ),
                )
                .order_by(ProjectJob.updated_at, ProjectJob.project_id)
                .limit(1)
                .with_for_update(skip_locked=True)
            )
            if job is None:
                return None
            assert now is not None
            job.state = "ingesting"
            job.token = uuid4()
            job.lease_until = now + LEASE
            job.updated_at = now
            return job.project_id, job.token

    async def update(
        self,
        project_id: UUID,
        token: UUID,
        state: str,
        snapshot_id: UUID | None = None,
        error: str | None = None,
    ) -> None:
        async with self.sessions.begin() as session:
            project = await session.get(Project, project_id, with_for_update=True)
            if project is None:
                raise Superseded
            job = await session.get(ProjectJob, project_id, with_for_update=True)
            if job is None or job.token != token or job.state not in ACTIVE[1:]:
                raise Superseded
            now = await session.scalar(select(func.statement_timestamp()))
            assert now is not None
            if job.lease_until is None or job.lease_until <= now:
                raise Superseded
            if snapshot_id is not None:
                project.snapshot_id = snapshot_id
            job.state, job.error, job.updated_at = state, error, now

    async def release(self, project_id: UUID, token: UUID) -> None:
        async with self.sessions.begin() as session:
            job = await session.get(ProjectJob, project_id, with_for_update=True)
            if job is not None and job.token == token:
                job.token = job.lease_until = None

    async def prepare(self, project_id: UUID, token: UUID) -> None:
        await self.update(project_id, token, "ingesting")
        async with self.sessions() as session:
            project = await session.get(Project, project_id)
            if project is None:
                raise Superseded
            workspace = await session.get(Workspace, project.workspace_id)
            if workspace is None:
                raise Superseded
            access = (workspace.id, workspace.revision) if self.hosted else None
            snapshot_id = project.snapshot_id
            repository, ref = project.repository, project.requested_ref or None
            if (
                self.hosted
                and snapshot_id
                and not await session.get(
                    WorkspaceSnapshot, (workspace.id, snapshot_id)
                )
            ):
                raise ExplorationError(
                    409, "project_access_revoked", "Snapshot access was removed"
                )
        status = await self.ingestion.status(snapshot_id) if snapshot_id else None
        if status is None or status.state == IngestionState.FAILED:
            # Resume a failed snapshot at the commit already selected by this job.
            status = await self.ingestion.submit(
                repository,
                status.commit_sha if status else ref,
                uuid4().hex,
                access,
                prepare_indexes=False,
            )
        await self.update(project_id, token, "ingesting", status.snapshot_id)
        while status.state not in (IngestionState.COMPLETED, IngestionState.FAILED):
            await asyncio.sleep(1)
            await self.update(project_id, token, "ingesting")
            status = await self.ingestion.status(status.snapshot_id)
        if status.state != IngestionState.COMPLETED:
            raise IngestionError(
                502, "project_ingestion_failed", "Repository ingestion failed"
            )
        await self.update(project_id, token, "analyzing")
        await analyze_snapshot(self.sessions, status.snapshot_id)
        await self.update(project_id, token, "indexing")
        await build_index(self.sessions, status.snapshot_id)
        await self.update(project_id, token, "completed")

    async def run(self) -> None:
        while True:
            try:
                claim = await self.claim()
                if claim is not None:
                    await self.process(*claim)
            except Exception as exc:
                logger.warning(
                    "project_worker_error",
                    extra={
                        "event_fields": {
                            "error_type": type(exc).__name__,
                        }
                    },
                )
            await asyncio.sleep(1)

    async def process(self, project_id: UUID, token: UUID) -> None:
        try:
            async with asyncio.timeout(540):
                await self.prepare(project_id, token)
        except Superseded:
            pass
        except Exception as exc:
            error = (
                exc.message
                if isinstance(exc, (IngestionError, ExplorationError))
                else "Project preparation could not finish. Retry to resume."
            )
            try:
                await self.update(project_id, token, "failed", error=error)
            except Superseded:
                pass
        finally:
            await self.release(project_id, token)
