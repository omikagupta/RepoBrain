"""Project lifecycle API for the operator and authenticated workspaces."""

import asyncio
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Security
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool
from starlette.requests import ClientDisconnect

from repobrain.database.models import (
    IngestionState,
    Project,
    ProjectJob,
    Repository,
    RepositorySnapshot,
    SaaSUser,
    SearchIndex,
    SourceFile,
    VectorIndex,
    Workspace,
)
from repobrain.graph.exploration import ExplorationError
from repobrain.ingestion.github import canonical_repository, validate_ref
from repobrain.project_worker import ACTIVE
from repobrain.quotas import QuotaExceeded
from repobrain.tenancy import authenticated, bearer, hidden, sessions_for
from repobrain.zip_import import ArchiveError, inspect_zip

router = APIRouter(prefix="/api/v1/projects", tags=["Projects"])
LOCAL_OWNER = UUID("124dfc9e-dc44-4dac-bca3-82e0fc1f821d")
UPLOAD_REPOSITORY = "Uploaded ZIP"


class NewProject(BaseModel):
    model_config = ConfigDict(extra="forbid")
    repository: str = Field(max_length=180)
    ref: str = Field(default="", max_length=200)

    @field_validator("repository")
    @classmethod
    def normalize(cls, value: str) -> str:
        return canonical_repository(
            value.strip().removeprefix("https://github.com/").rstrip("/")
        )

    @field_validator("ref")
    @classmethod
    def validate_reference(cls, value: str) -> str:
        return validate_ref(value) if value else ""


class Rename(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=140)


class ProjectView(BaseModel):
    id: UUID
    name: str
    repository: str
    ref: str
    snapshot_id: UUID | None
    commit_sha: str | None
    state: str
    error: str | None
    source_digest: str | None = None


def project_view(
    project: Project, job: ProjectJob, revision: str | None
) -> ProjectView:
    private = project.repository == UPLOAD_REPOSITORY
    return ProjectView(
        id=project.id,
        name=project.name,
        repository=project.repository,
        ref="" if private else project.requested_ref,
        snapshot_id=project.snapshot_id,
        commit_sha=None if private else revision,
        state=job.state,
        error=job.error,
        source_digest=revision if private else None,
    )


async def project_owner(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Security(bearer)],
) -> UUID:
    if request.headers.get("x-repobrain-demo") == "1":
        raise hidden()
    if request.app.state.tokens is not None:
        return await authenticated(request, credentials)
    return LOCAL_OWNER


Owner = Annotated[UUID, Depends(project_owner)]


async def workspace_for(
    session: AsyncSession, owner: UUID, *, create_local: bool = False
) -> Workspace | None:
    if create_local:
        await session.execute(
            insert(SaaSUser).values(id=owner).on_conflict_do_nothing()
        )
        await session.execute(
            insert(Workspace).values(owner_id=owner).on_conflict_do_nothing()
        )
    return (
        await session.scalars(
            select(Workspace)
            .join(SaaSUser)
            .where(Workspace.owner_id == owner, SaaSUser.deleted_at.is_(None))
            .with_for_update(of=Workspace)
        )
    ).one_or_none()


async def view(session: AsyncSession, project: Project, job: ProjectJob) -> ProjectView:
    sha = (
        await session.scalar(
            select(RepositorySnapshot.commit_sha).where(
                RepositorySnapshot.id == project.snapshot_id
            )
        )
        if project.snapshot_id
        else None
    )
    return project_view(project, job, sha)


async def owned(
    session: AsyncSession, owner: UUID, project_id: UUID
) -> tuple[Project, ProjectJob]:
    project = await session.scalar(
        select(Project)
        .join(Workspace)
        .join(SaaSUser)
        .where(
            Project.id == project_id,
            Workspace.owner_id == owner,
            SaaSUser.deleted_at.is_(None),
        )
        .with_for_update(of=Project)
    )
    if project is None:
        raise hidden()
    return project, await session.get_one(ProjectJob, project.id, with_for_update=True)


@router.get("")
async def list_projects(
    request: Request, owner: Owner, q: Annotated[str, Field(max_length=140)] = ""
) -> list[ProjectView]:
    async with sessions_for(request)() as session:
        rows = await session.execute(
            select(Project, ProjectJob, RepositorySnapshot.commit_sha)
            .select_from(Project)
            .join(ProjectJob)
            .join(Workspace)
            .join(SaaSUser)
            .outerjoin(RepositorySnapshot, Project.snapshot_id == RepositorySnapshot.id)
            .where(Workspace.owner_id == owner, SaaSUser.deleted_at.is_(None))
            .where(
                Project.name.icontains(q, autoescape=True)
                | Project.repository.icontains(q, autoescape=True)
            )
            .order_by(ProjectJob.updated_at.desc(), Project.id)
            .limit(100)
        )
        return [project_view(project, job, sha) for project, job, sha in rows]


@router.get("/upload-policy")
async def upload_policy(request: Request, owner: Owner) -> dict[str, bool | int]:
    settings = request.app.state.settings
    return {
        "enabled": owner == LOCAL_OWNER
        and settings.deployment_mode == "local"
        and settings.zip_import_enabled
        and request.headers.get("x-repobrain-demo") != "1",
        "max_bytes": settings.zip_upload_bytes,
    }


@router.post("/upload", status_code=202)
async def upload_project(
    request: Request,
    owner: Owner,
    name: Annotated[str, Query(min_length=1, max_length=140)],
) -> ProjectView:
    settings = request.app.state.settings
    if (await upload_policy(request, owner))["enabled"] is not True:
        raise hidden()
    if request.headers.get("content-type") != "application/zip":
        raise ExplorationError(415, "zip_type", "Send ZIP data as application/zip")
    if not name.strip() or any(ord(char) < 32 or ord(char) == 127 for char in name):
        raise ExplorationError(422, "project_name", "Enter a valid project name")
    # This check and reservation have no intervening await.
    if request.app.state.zip_active:
        raise QuotaExceeded("zip_busy", "Another upload is in progress", 5)
    request.app.state.zip_active = True
    try:
        data = bytearray()
        async with asyncio.timeout(20):
            async for chunk in request.stream():
                if len(data) + len(chunk) > settings.zip_upload_bytes:
                    raise ExplorationError(
                        413, "zip_size", "ZIP exceeds the upload limit"
                    )
                data.extend(chunk)
        upload = await run_in_threadpool(inspect_zip, bytes(data), settings)
        async with sessions_for(request).begin() as session:
            workspace = await workspace_for(session, owner, create_local=True)
            assert workspace is not None
            existing = await session.scalar(
                select(Project).where(
                    Project.workspace_id == workspace.id,
                    Project.repository == UPLOAD_REPOSITORY,
                    Project.requested_ref == upload.digest,
                )
            )
            if existing is not None:
                return await view(
                    session, existing, await session.get_one(ProjectJob, existing.id)
                )
            count = await session.scalar(
                select(func.count())
                .select_from(Project)
                .where(Project.workspace_id == workspace.id)
            )
            if count is not None and count >= 100:
                raise QuotaExceeded(
                    "project_limit", "Remove a project before adding another.", 60
                )
            private_count = await session.scalar(
                select(func.count())
                .select_from(RepositorySnapshot)
                .where(RepositorySnapshot.upload_workspace_id == workspace.id)
            )
            if (
                private_count is not None
                and private_count >= settings.zip_snapshot_limit
            ):
                raise QuotaExceeded(
                    "zip_storage_limit",
                    "Remove an uploaded project before importing another.",
                    60,
                )
            repository = Repository(
                owner="_uploads", name=workspace.id.hex + "-" + upload.digest
            )
            session.add(repository)
            await session.flush()
            snapshot = RepositorySnapshot(
                repository_id=repository.id,
                commit_sha=upload.digest,
                upload_workspace_id=workspace.id,
                ingestion_state=IngestionState.COMPLETED,
                upload_skipped_entries=upload.skipped,
            )
            session.add(snapshot)
            await session.flush()
            session.add_all(
                SourceFile(
                    snapshot_id=snapshot.id,
                    path=file.path,
                    content=file.content,
                    content_sha256=file.content_sha256,
                    line_count=file.line_count,
                    language="python",
                )
                for file in upload.files
            )
            project = Project(
                workspace_id=workspace.id,
                repository=UPLOAD_REPOSITORY,
                name=name.strip(),
                requested_ref=upload.digest,
                snapshot_id=snapshot.id,
            )
            session.add(project)
            await session.flush()
            job = ProjectJob(project_id=project.id, state="queued")
            session.add(job)
            return project_view(project, job, upload.digest)
    except (TimeoutError, ClientDisconnect):
        raise ExplorationError(
            408, "zip_timeout", "ZIP upload did not finish"
        ) from None
    except ArchiveError as exc:
        raise ExplorationError(422, "invalid_zip", str(exc)) from None
    finally:
        request.app.state.zip_active = False


@router.post("", status_code=202)
async def create_project(
    request: Request, owner: Owner, payload: NewProject
) -> ProjectView:
    settings = request.app.state.settings
    hosted = settings.deployment_mode == "hosted"
    if hosted and not settings.hosted_prepare_indexes:
        raise ExplorationError(
            503,
            "project_preparation_disabled",
            "Hosted project preparation is disabled",
        )
    async with sessions_for(request).begin() as session:
        workspace = await workspace_for(session, owner, create_local=not hosted)
        if workspace is None:
            raise hidden()
        existing = await session.scalar(
            select(Project).where(
                Project.workspace_id == workspace.id,
                Project.repository == payload.repository,
                Project.requested_ref == payload.ref,
            )
        )
        if existing is not None:
            return await view(
                session, existing, await session.get_one(ProjectJob, existing.id)
            )
        count = await session.scalar(
            select(func.count())
            .select_from(Project)
            .where(Project.workspace_id == workspace.id)
        )
        if count is not None and count >= (
            settings.hosted_repository_limit if hosted else 100
        ):
            raise QuotaExceeded(
                "project_limit", "Remove a project before adding another.", 60
            )
        project = Project(
            workspace_id=workspace.id,
            repository=payload.repository,
            name=payload.repository,
            requested_ref=payload.ref,
        )
        session.add(project)
        await session.flush()
        job = ProjectJob(project_id=project.id, state="queued")
        session.add(job)
        return await view(session, project, job)


@router.get("/{project_id}")
async def get_project(request: Request, owner: Owner, project_id: UUID) -> ProjectView:
    async with sessions_for(request)() as session:
        return await view(session, *await owned(session, owner, project_id))


@router.post("/{project_id}/rename")
async def rename_project(
    request: Request, owner: Owner, project_id: UUID, payload: Rename
) -> ProjectView:
    async with sessions_for(request).begin() as session:
        project, job = await owned(session, owner, project_id)
        project.name = payload.name
        return await view(session, project, job)


@router.post("/{project_id}/jobs/{action}")
async def change_job(
    request: Request, owner: Owner, project_id: UUID, action: str
) -> ProjectView:
    async with sessions_for(request).begin() as session:
        project, job = await owned(session, owner, project_id)
        if action == "cancel" and job.state in ACTIVE:
            job.state = "cancelled"
        elif action == "retry" and job.state in ("failed", "cancelled"):
            job.state = "queued"
            job.error = None
        else:
            raise ExplorationError(
                409, "job_state_conflict", "Action unavailable for this job state"
            )
        now = await session.scalar(select(func.statement_timestamp()))
        assert now is not None
        job.updated_at = now
        return await view(session, project, job)


@router.delete("/{project_id}", status_code=204)
async def delete_project(request: Request, owner: Owner, project_id: UUID) -> None:
    async with sessions_for(request).begin() as session:
        project, job = await owned(session, owner, project_id)
        now = await session.scalar(select(func.statement_timestamp()))
        assert now is not None
        if job.state in ACTIVE or (
            job.lease_until is not None and job.lease_until > now
        ):
            raise ExplorationError(
                409,
                "job_active",
                "Cancel preparation and wait for the current stage before deleting",
            )
        await session.delete(project)
        if project.repository == UPLOAD_REPOSITORY and project.snapshot_id:
            snapshot = await session.get(
                RepositorySnapshot, project.snapshot_id, with_for_update=True
            )
            if (
                snapshot is not None
                and snapshot.upload_workspace_id == project.workspace_id
            ):
                vector = await session.get(VectorIndex, snapshot.id)
                if vector is not None:
                    await session.delete(vector)
                    await session.flush()
                lexical = await session.get(SearchIndex, snapshot.id)
                if lexical is not None:
                    await session.delete(lexical)
                    await session.flush()
                repository = await session.get_one(Repository, snapshot.repository_id)
                await session.delete(repository)
