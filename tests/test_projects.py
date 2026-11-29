import asyncio
from collections.abc import Awaitable, Callable
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import func, update
from test_ingestion import SHA, FixtureGitHub
from test_tenancy import ISSUER, Signing

from repobrain.database.connection import create_database_engine, create_session_factory
from repobrain.database.models import Project, ProjectJob
from repobrain.ingestion.service import IngestionService
from repobrain.main import create_app
from repobrain.project_worker import ProjectWorker, Superseded
from repobrain.projects import LOCAL_OWNER, workspace_for
from repobrain.settings import Settings


@pytest.mark.postgres
@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("stage", "builder"),
    [("analyzing", "analyze_snapshot"), ("indexing", "build_index")],
)
async def test_cancel_and_retry_while_preparing(
    migrated_database: Settings,
    monkeypatch: pytest.MonkeyPatch,
    stage: str,
    builder: str,
) -> None:
    from repobrain import project_worker

    started, resume = asyncio.Event(), asyncio.Event()
    original: Callable[..., Awaitable[object]] = getattr(project_worker, builder)

    async def pause(*args: object) -> object:
        started.set()
        await resume.wait()
        return await original(*args)

    monkeypatch.setattr(project_worker, builder, pause)
    fixture = FixtureGitHub("sample/preparation-" + uuid4().hex)
    app = create_app(migrated_database, github_transport=fixture.transport())
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://local"
        ) as client,
    ):
        response = await client.post(
            "/api/v1/projects", json={"repository": fixture.repository}
        )
        assert response.status_code == 202
        path = "/api/v1/projects/" + response.json()["id"]
        await asyncio.wait_for(started.wait(), 10)
        assert (await client.get(path)).json()["state"] == stage
        assert (await client.post(path + "/jobs/cancel")).json()["state"] == "cancelled"
        assert (await client.delete(path)).status_code == 409
        assert (await client.post(path + "/jobs/retry")).json()["state"] == "queued"
        assert (await client.get(path)).json()["state"] == "queued"
        resume.set()
        async with asyncio.timeout(15):
            while (await client.get(path)).json()["state"] != "completed":
                await asyncio.sleep(0.2)
        assert (await client.get(path)).json()["commit_sha"] == SHA
        async with asyncio.timeout(5):
            while (await client.delete(path)).status_code == 409:
                await asyncio.sleep(0.2)


class PausedPreparation(ProjectWorker):
    entered: asyncio.Event

    async def prepare(self, project_id: UUID, token: UUID) -> None:
        self.entered.set()
        await asyncio.Event().wait()


@pytest.mark.postgres
@pytest.mark.asyncio
async def test_project_guard_blocks_other_workers_through_expiry_and_timeout(
    migrated_database: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    from repobrain import project_worker

    engine = create_database_engine(migrated_database)
    guard = create_database_engine(migrated_database, project_guard=True)
    other_guard = create_database_engine(migrated_database, project_guard=True)
    sessions = create_session_factory(engine)
    try:
        async with httpx.AsyncClient() as upstream:
            ingestion = IngestionService(sessions, upstream, migrated_database)
            worker = PausedPreparation(ingestion)
            worker.entered = asyncio.Event()
            other = ProjectWorker(ingestion)
            async with sessions.begin() as session:
                workspace = await workspace_for(session, LOCAL_OWNER, create_local=True)
                assert workspace is not None
                project = Project(
                    workspace_id=workspace.id,
                    name="Guard test",
                    repository="sample/" + uuid4().hex,
                    requested_ref="",
                )
                session.add(project)
                await session.flush()
                session.add(ProjectJob(project_id=project.id))
            async with asyncio.TaskGroup() as tasks:
                running = tasks.create_task(worker.run_once(guard))
                await asyncio.wait_for(worker.entered.wait(), 5)
                async with sessions.begin() as session:
                    job = await session.get_one(ProjectJob, project.id)
                    token = job.token
                    await session.execute(
                        update(ProjectJob)
                        .where(ProjectJob.project_id == project.id)
                        .values(lease_until=func.statement_timestamp())
                    )
                await other.run_once(other_guard)
                async with sessions() as session:
                    assert (
                        await session.get_one(ProjectJob, project.id)
                    ).token == token
                running.cancel()

            monkeypatch.setattr(project_worker, "PROCESS_TIMEOUT", 0)
            await other.run_once(other_guard)
            async with sessions.begin() as session:
                job = await session.get_one(ProjectJob, project.id)
                assert job.state == "failed" and job.token is None
                await session.delete(await session.get_one(Project, project.id))
    finally:
        await other_guard.dispose()
        await guard.dispose()
        await engine.dispose()


@pytest.mark.postgres
@pytest.mark.asyncio
async def test_expired_project_lease_fences_stale_writes(
    migrated_database: Settings,
) -> None:
    engine = create_database_engine(migrated_database)
    sessions = create_session_factory(engine)
    try:
        async with httpx.AsyncClient() as upstream:
            worker = ProjectWorker(
                IngestionService(sessions, upstream, migrated_database)
            )
            async with sessions.begin() as session:
                workspace = await workspace_for(session, LOCAL_OWNER, create_local=True)
                assert workspace is not None
                project = Project(
                    workspace_id=workspace.id,
                    name="Lease test",
                    repository="sample/" + uuid4().hex,
                    requested_ref="",
                )
                session.add(project)
                await session.flush()
                session.add(ProjectJob(project_id=project.id))
            first = await worker.claim()
            assert first is not None and first[0] == project.id
            assert await worker.claim() is None
            async with sessions.begin() as session:
                await session.execute(
                    update(ProjectJob)
                    .where(ProjectJob.project_id == project.id)
                    .values(lease_until=func.statement_timestamp())
                )
            replacement = await worker.claim()
            assert replacement is not None and replacement[0] == project.id
            assert first[1] != replacement[1]
            with pytest.raises(Superseded):
                await worker.update(*first, "completed")
            await worker.release(*first)
            await worker.update(*replacement, "completed")
            await worker.release(*replacement)
            async with sessions.begin() as session:
                await session.delete(await session.get_one(Project, project.id))
    finally:
        await engine.dispose()


@pytest.mark.postgres
@pytest.mark.asyncio
async def test_project_lifecycle(migrated_database: Settings) -> None:
    fixtures = [FixtureGitHub("sample/project-" + uuid4().hex) for _ in range(2)]
    fixtures[0].pause = asyncio.Event()
    signing = Signing()
    alice, bob = signing.headers(uuid4()), signing.headers(uuid4())

    async def upstream(request: httpx.Request) -> httpx.Response:
        for fixture in fixtures:
            if request.url.path.startswith("/repos/" + fixture.repository):
                return await fixture.handle(request)
        return httpx.Response(404)

    def app_factory() -> FastAPI:
        return create_app(
            Settings(
                deployment_mode="hosted",
                auth_issuer=ISSUER,
                database_url=migrated_database.database_url,
                hosted_prepare_indexes=True,
            ),
            github_transport=httpx.MockTransport(upstream),
            auth_transport=httpx.MockTransport(signing.jwks),
        )

    base = "/api/v1/projects"
    paths = []
    app = app_factory()
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://local"
        ) as client,
    ):
        assert (await client.get(base)).status_code == 401
        for headers in (alice, bob):
            assert (
                await client.post("/api/v1/workspace", headers=headers)
            ).status_code == 200
        invalid = await client.post(
            base, headers=alice, json={"repository": "https://example.org/nope"}
        )
        assert invalid.status_code == 422
        for fixture in fixtures:
            payload = {"repository": "https://github.com/" + fixture.repository}
            created, duplicate = await asyncio.gather(
                client.post(base, headers=alice, json=payload),
                client.post(base, headers=alice, json=payload),
            )
            assert created.status_code == 202, created.text
            path = base + "/" + created.json()["id"]
            paths.append(path)
            assert duplicate.status_code == 202
            assert duplicate.json()["id"] == created.json()["id"]
        await asyncio.wait_for(fixtures[0].entered.wait(), 10)
        running = (await client.get(paths[0], headers=alice)).json()
        assert running["state"] == "ingesting"
        assert (await client.post(paths[0] + "/jobs/cancel", headers=alice)).json()[
            "state"
        ] == "cancelled"
        assert (await client.post(paths[0] + "/jobs/retry", headers=alice)).json()[
            "state"
        ] == "queued"

    # Restart while the fixture holds ingestion open. Readiness and source
    # preparation run against the same real PostgreSQL database afterward.
    fixtures[0].pause.set()
    app = app_factory()
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://local"
        ) as client,
    ):
        for path in paths:
            async with asyncio.timeout(30):
                while True:
                    result = (await client.get(path, headers=alice)).json()
                    assert result["state"] != "failed", result
                    if result["state"] == "completed":
                        break
                    await asyncio.sleep(0.4)
            assert result["commit_sha"] == SHA
            assert (await client.get(path, headers=bob)).status_code == 404
            assert (await client.delete(path, headers=bob)).status_code == 404
            assert (
                await client.post(path + "/jobs/retry", headers=bob)
            ).status_code == 404
            assert (
                await client.post(
                    path + "/rename", headers=bob, json={"name": "hidden"}
                )
            ).status_code == 404
            scope = "/api/v1/snapshots/" + result["snapshot_id"]
            assert (
                await client.get(scope + "/graph", headers=alice)
            ).status_code == 200
            assert (
                await client.get(scope + "/search/lexical?q=first", headers=alice)
            ).status_code == 200
            assert (
                await client.post(
                    path + "/rename", headers=alice, json={"name": "Reviewed"}
                )
            ).json()["name"] == "Reviewed"
            assert any(
                item["name"] == "Reviewed"
                for item in (
                    await client.get(base + "?q=reviewed", headers=alice)
                ).json()
            )
            assert (await client.delete(path, headers=alice)).status_code == 204
            assert (
                await client.get(scope + "/graph", headers=alice)
            ).status_code == 200
