import asyncio
import io
import stat
import struct
import zipfile
from collections.abc import AsyncIterator
from uuid import UUID, uuid4

import httpx
import pytest
from test_tenancy import ISSUER, Signing

from repobrain.database.models import WorkspaceSnapshot
from repobrain.main import create_app
from repobrain.settings import Settings
from repobrain.zip_import import ArchiveError, inspect_zip


def archive(path: str, source: str) -> bytes:
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", zipfile.ZIP_DEFLATED) as writer:
        writer.writestr(path, source)
    return stream.getvalue()


@pytest.mark.asyncio
async def test_upload_admission_released_on_cancellation() -> None:
    app = create_app(Settings(zip_import_enabled=True))
    entered = asyncio.Event()

    async def partial() -> AsyncIterator[bytes]:
        yield b"PK"
        entered.set()
        await asyncio.Event().wait()

    url = "/api/v1/projects/upload?name=Cancelled"
    headers = {"Content-Type": "application/zip"}
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://local"
    ) as client:
        async with asyncio.TaskGroup() as group:
            pending = group.create_task(
                client.post(url, headers=headers, content=partial())
            )
            await asyncio.wait_for(entered.wait(), 5)
            blocked = await client.post(url, headers=headers, content=b"invalid")
            assert blocked.status_code == 429
            pending.cancel()
        rejected = await client.post(url, headers=headers, content=b"invalid")
        assert rejected.status_code == 422


@pytest.mark.parametrize(
    "payload",
    [
        b"bad ZIP",
        archive("../main.py", "pass"),
        archive("C:/main.py", "pass"),
        archive("large.py", "a" * 200_000),
        archive(".git/main.py", "pass"),
    ],
)
def test_reject_unsafe_archives(payload: bytes) -> None:
    with pytest.raises(ArchiveError):
        inspect_zip(payload, Settings())


@pytest.mark.parametrize("symlink", [False, True])
def test_reject_duplicate_or_link(symlink: bool) -> None:
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as writer:
        writer.writestr("main.py", "pass")
        entry = zipfile.ZipInfo("link.py" if symlink else "MAIN.py")
        if symlink:
            entry.create_system = 3
            entry.external_attr = (stat.S_IFLNK | 0o777) << 16
        writer.writestr(entry, "main.py")
    with pytest.raises(ArchiveError):
        inspect_zip(stream.getvalue(), Settings())


@pytest.mark.parametrize(
    "paths",
    [
        ("Café/a.py", "Cafe\u0301/b.py"),
        ("Src/a.py", "src/b.py"),
        ("src", "src/main.py"),
    ],
)
def test_reject_ambiguous_directory_spellings(paths: tuple[str, str]) -> None:
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as writer:
        for path in paths:
            writer.writestr(path, "pass")
    with pytest.raises(ArchiveError):
        inspect_zip(stream.getvalue(), Settings())


def test_reject_inconsistent_member_size() -> None:
    data = bytearray(archive("main.py", "pass\n"))
    central = data.index(b"PK\x01\x02")
    struct.pack_into("<I", data, central + 24, 1)
    with pytest.raises(ArchiveError, match="inconsistent compressed data"):
        inspect_zip(bytes(data), Settings())


@pytest.mark.postgres
@pytest.mark.asyncio
async def test_upload_graph_search_and_deletion(migrated_database: Settings) -> None:
    app = create_app(
        Settings(database_url=migrated_database.database_url, zip_import_enabled=True)
    )
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://local"
        ) as client,
    ):
        upload = "/api/v1/projects/upload?name=Synthetic"
        headers = {"Content-Type": "application/zip"}
        oversized = await client.post(
            upload, content=b"x" * (4 * 1024**2 + 1), headers=headers
        )
        assert oversized.status_code == 413
        for index in range(2):
            data = archive("main.py", f"def example():\n    return {index}\n")
            response = await client.post(upload, content=data, headers=headers)
            assert response.status_code == 202, response.text
            row = response.json()
            assert len(row["source_digest"]) == 64 and row["commit_sha"] is None
            duplicate = await client.post(upload, content=data, headers=headers)
            assert duplicate.json()["id"] == row["id"]
            path = "/api/v1/projects/" + row["id"]
            async with asyncio.timeout(20):
                while (await client.get(path)).json()["state"] != "completed":
                    await asyncio.sleep(0.2)
            scope = "/api/v1/snapshots/" + row["snapshot_id"]
            assert (await client.get(scope + "/graph")).json()["node_count"] == 2
            hits = (await client.get(scope + "/search/lexical?q=example")).json()[
                "results"
            ]
            assert hits and hits[0]["permalink"] == ""
            answer = await client.post(
                scope + "/answer",
                json={"question": "example", "retrieval_mode": "lexical"},
            )
            assert answer.status_code == 403
            explanation = await client.post(scope + "/understanding/explanation")
            assert explanation.status_code == 403
            lesson = await client.post(
                scope + "/learning/generate",
                json={"unit": "architecture", "difficulty": "advanced"},
            )
            assert lesson.status_code == 403
            chat = await client.post(scope + "/sessions")
            assert chat.status_code == 201
            response = await client.post(
                scope + "/sessions/" + chat.json()["id"] + "/turns",
                json={
                    "snapshot_id": row["snapshot_id"],
                    "question": "Explain this",
                    "retrieval_mode": "lexical",
                    "previous_questions": [],
                    "request_id": row["id"],
                    "revision": 0,
                },
            )
            assert response.status_code == 403
            assert response.json()["error"]["code"] == "private_generation_disabled"
            conversation = await client.post(
                scope + "/conversation/answer",
                json={
                    "snapshot_id": row["snapshot_id"],
                    "previous_questions": ["example"],
                    "question": "How does it work?",
                    "retrieval_mode": "lexical",
                },
            )
            assert conversation.status_code == 403
            source = await client.get(scope + "/source?path=main.py")
            assert source.json()["source_digest"] == row["source_digest"]
            assert source.json()["permalink"] == ""
            progress = scope + "/learning"
            assert (await client.get(progress)).json()["completed"] == []
            completed = await asyncio.gather(
                *(
                    client.post(
                        progress,
                        json={
                            "action": "complete",
                            "lesson": unit,
                            "difficulty": "advanced",
                        },
                    )
                    for unit in ("architecture", "symbols")
                )
            )
            assert all(item.status_code == 200 for item in completed)
            bookmark = {"action": "bookmark", "path": "main.py", "line": 2}
            for _ in range(2):
                assert (await client.post(progress, json=bookmark)).status_code == 200
            assert (
                await client.post(progress, json={**bookmark, "line": 3})
            ).status_code == 422
            assert (
                await client.post(progress, json={**bookmark, "path": "../main.py"})
            ).status_code == 422
            saved = (await client.get(progress)).json()
            assert saved["completed"] == ["architecture", "symbols"]
            assert saved["difficulty"] == "advanced"
            assert saved["bookmarks"] == [{"path": "main.py", "line": 2}]
            assert (
                await client.post(
                    progress,
                    json={"action": "reset"},
                    headers={"X-RepoBrain-Demo": "1"},
                )
            ).status_code == 404
            understanding = await client.get(scope + "/understanding")
            assert understanding.status_code == 200
            assert understanding.json()["source_digest"] == row["source_digest"]
            assert understanding.json()["symbols"][0]["qualified_name"].endswith(
                ".example"
            )
            assert (
                await client.get(
                    scope + "/understanding", headers={"X-RepoBrain-Demo": "1"}
                )
            ).status_code == 404
            assert (
                await client.get(scope + "/graph", headers={"X-RepoBrain-Demo": "1"})
            ).status_code == 404
            assert (
                await client.get(path, headers={"X-RepoBrain-Demo": "1"})
            ).status_code == 404
            async with asyncio.timeout(5):
                while (deleted := await client.delete(path)).status_code == 409:
                    await asyncio.sleep(0.1)
            assert deleted.status_code == 204, deleted.text
            assert (await client.get(progress)).status_code == 404
            assert (await client.get(scope + "/graph")).status_code == 404


@pytest.mark.postgres
@pytest.mark.asyncio
async def test_hosted_mode_cannot_read_uploaded_snapshot(
    migrated_database: Settings,
) -> None:
    local = create_app(
        Settings(database_url=migrated_database.database_url, zip_import_enabled=True)
    )
    async with (
        local.router.lifespan_context(local),
        httpx.AsyncClient(
            transport=httpx.ASGITransport(app=local),
            base_url="http://local",
        ) as client,
    ):
        created = await client.post(
            "/api/v1/projects/upload?name=Private",
            headers={"Content-Type": "application/zip"},
            content=archive("privacy.py", "def private_example():\n    pass\n"),
        )
        assert created.status_code == 202, created.text
        row = created.json()

    signing = Signing()
    hosted = create_app(
        Settings(
            deployment_mode="hosted",
            auth_issuer=ISSUER,
            database_url=migrated_database.database_url,
            zip_import_enabled=True,
        ),
        auth_transport=httpx.MockTransport(signing.jwks),
    )
    headers = signing.headers(uuid4())
    async with (
        hosted.router.lifespan_context(hosted),
        httpx.AsyncClient(
            transport=httpx.ASGITransport(app=hosted),
            base_url="http://local",
            headers=headers,
        ) as client,
    ):
        workspace = await client.post("/api/v1/workspace")
        assert workspace.status_code == 200
        assert not (await client.get("/api/v1/projects/upload-policy")).json()[
            "enabled"
        ]
        assert (await client.get("/api/v1/projects/" + row["id"])).status_code == 404
        async with hosted.state.database_sessions.begin() as session:
            session.add(
                WorkspaceSnapshot(
                    workspace_id=UUID(workspace.json()["id"]),
                    snapshot_id=UUID(row["snapshot_id"]),
                )
            )
        scope = "/api/v1/snapshots/" + row["snapshot_id"]
        for route in (
            "/graph",
            "/understanding",
            "/learning",
            "/nodes",
            "/edges",
            "/readiness",
            "/source?path=privacy.py",
            "/search/lexical?q=private_example",
            "/search/vector?q=private_example",
            "/search/hybrid?q=private_example",
            "/search/graph-enhanced?q=private_example",
        ):
            assert (await client.get(scope + route)).status_code == 404
        assert (
            await client.post(scope + "/answer", json={"question": "Explain this"})
        ).status_code == 404
