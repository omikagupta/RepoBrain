import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from http import HTTPStatus
from typing import Literal
from uuid import UUID

import httpx
from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.exc import TimeoutError as PoolTimeout
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from starlette.exceptions import HTTPException
from starlette.responses import JSONResponse

from repobrain.answers.provider import (
    Generation,
    GenerationProvider,
    OpenAICompatibleProvider,
)
from repobrain.answers.routes import router as answers_router
from repobrain.answers.sessions import library_router
from repobrain.answers.sessions import router as chat_router
from repobrain.database.connection import create_database_engine, create_session_factory
from repobrain.database.models import Base, RepositorySnapshot
from repobrain.graph.exploration import ExplorationError
from repobrain.graph.routes import router as graph_router
from repobrain.hosted_bounds import HostedBounds
from repobrain.ingestion.github import IngestionError
from repobrain.ingestion.routes import router as ingestion_router
from repobrain.ingestion.service import IngestionService
from repobrain.learning import router as learning_router
from repobrain.observability import RequestMiddleware, configure_logging, error_response
from repobrain.project_worker import ProjectWorker
from repobrain.projects import router as projects_router
from repobrain.quotas import QuotaExceeded
from repobrain.search.embedding import EmbeddingProvider, LocalOnnxProvider
from repobrain.search.readiness import router as readiness_router
from repobrain.search.routes import router as search_router
from repobrain.settings import Settings
from repobrain.tenancy import Tokens, hidden, protect, sessions_for
from repobrain.tenancy import router as workspace_router


class HealthResponse(BaseModel):
    status: Literal["healthy"] = "healthy"


async def protect_private_demo(request: Request) -> None:
    if request.headers.get("x-repobrain-demo") != "1":
        return
    raw = request.path_params.get("snapshot_id")
    if raw is None:
        return
    try:
        snapshot_id = UUID(raw)
    except ValueError:
        return
    async with sessions_for(request)() as session:
        snapshot = await session.get(RepositorySnapshot, snapshot_id)
        if snapshot is not None and snapshot.upload_workspace_id is not None:
            raise hidden()


async def verify_database(
    sessions: async_sessionmaker[AsyncSession], *, check_browser_roles: bool = False
) -> None:
    try:
        async with asyncio.timeout(8), sessions() as session:
            versions = (
                await session.scalars(text("SELECT version_num FROM alembic_version"))
            ).all()
            vector = await session.scalar(
                text(
                    "SELECT EXISTS "
                    "(SELECT 1 FROM pg_extension WHERE extname = 'vector') "
                    "AND to_regtype('vector') IS NOT NULL"
                )
            )
            if versions == ["0012_session_organization"] and vector:
                if not check_browser_roles or not await session.scalar(
                    text(
                        """
                        SELECT EXISTS (
                            SELECT 1 FROM pg_catalog.pg_roles AS browser_role
                            CROSS JOIN pg_catalog.pg_class AS relation
                            WHERE browser_role.rolname IN ('anon', 'authenticated')
                            AND relation.relkind IN ('r', 'p')
                            AND pg_catalog.pg_table_is_visible(relation.oid)
                            AND relation.relname::text = ANY(CAST(:tables AS text[]))
                            AND (
                                pg_catalog.has_table_privilege(
                                    browser_role.oid, relation.oid,
                                    :table_privileges
                                )
                                OR pg_catalog.has_any_column_privilege(
                                    browser_role.oid, relation.oid,
                                    'SELECT, INSERT, UPDATE, REFERENCES'
                                )
                            )
                        )
                        """
                    ),
                    {
                        "tables": [*Base.metadata.tables, "alembic_version"],
                        "table_privileges": (
                            "SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, "
                            "TRIGGER"
                        ),
                    },
                ):
                    return
    except Exception:
        pass
    raise RuntimeError(
        "Deployment database is unavailable or has an incompatible schema "
        "or permissions"
    )


def create_app(
    settings: Settings | None = None,
    *,
    github_transport: httpx.AsyncBaseTransport | None = None,
    auth_transport: httpx.AsyncBaseTransport | None = None,
    embedding_provider: EmbeddingProvider | None = None,
    generation_provider: GenerationProvider | None = None,
) -> FastAPI:
    settings = settings if settings is not None else Settings()
    configure_logging(settings.log_level_number)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        if settings.database_url is None:
            app.state.database_sessions = None
            yield
            return
        try:
            engine = create_database_engine(settings)
        except OSError:
            raise RuntimeError(
                "Deployment database TLS configuration is invalid"
            ) from None
        app.state.database_sessions = create_session_factory(engine)
        try:
            if settings.require_deployment_readiness:
                await verify_database(
                    app.state.database_sessions, check_browser_roles=True
                )
            async with httpx.AsyncClient(
                trust_env=False,
                transport=github_transport,
                timeout=10,
                limits=httpx.Limits(max_connections=settings.ingestion_concurrency),
            ) as client:
                service = IngestionService(
                    app.state.database_sessions, client, settings
                )
                app.state.ingestion = service
                guard = (
                    create_database_engine(settings, project_guard=True)
                    if settings.deployment_mode == "local"
                    or settings.hosted_prepare_indexes
                    else None
                )
                worker = (
                    asyncio.create_task(ProjectWorker(service).run(guard))
                    if guard is not None
                    else None
                )
                try:
                    yield
                finally:
                    if worker is not None:
                        worker.cancel()
                        await asyncio.gather(worker, return_exceptions=True)
                    if guard is not None:
                        await guard.dispose()
                    app.state.ingestion = None
                    await service.close()
        finally:
            await engine.dispose()
            app.state.database_sessions = None

    hosted = settings.deployment_mode == "hosted"
    app = FastAPI(title="RepoBrain", lifespan=lifespan)
    app.state.settings = settings
    app.state.zip_active = False
    app.state.tokens = (
        Tokens(settings.auth_issuer, settings.auth_audience, auth_transport)
        if hosted and settings.auth_issuer is not None
        else None
    )
    if generation_provider is None and settings.generation_endpoint is not None:
        generation_provider = OpenAICompatibleProvider(settings)
    app.state.generation = Generation(
        generation_provider,
        settings.generation_timeout,
        settings.generation_concurrency,
    )
    app.state.embedding_provider = (
        None
        if hosted
        else embedding_provider or LocalOnnxProvider(settings.vector_model_dir)
    )
    if hosted:
        app.add_middleware(HostedBounds, settings=settings)
        if settings.hosted_frontend_origin is not None:
            app.add_middleware(
                CORSMiddleware,
                allow_origins=[settings.hosted_frontend_origin],
                allow_methods=["GET", "POST", "DELETE"],
                allow_headers=["Authorization", "Content-Type"],
                expose_headers=["Retry-After", "X-Request-ID"],
                max_age=600,
            )
    app.add_middleware(RequestMiddleware)
    for router in (
        ingestion_router,
        graph_router,
        search_router,
        readiness_router,
        answers_router,
    ):
        app.include_router(
            router, dependencies=[Depends(protect if hosted else protect_private_demo)]
        )
    if hosted:
        app.include_router(workspace_router)
    app.include_router(projects_router)
    app.include_router(learning_router)
    app.include_router(chat_router)
    app.include_router(library_router)

    @app.exception_handler(ExplorationError)
    async def handle_exploration_error(
        request: Request, exc: ExplorationError
    ) -> JSONResponse:
        headers = (
            {"Retry-After": str(exc.retry_after)}
            if isinstance(exc, QuotaExceeded)
            else None
        )
        return error_response(request, exc.status, exc.code, exc.message, headers)

    @app.exception_handler(IngestionError)
    async def handle_ingestion_error(
        request: Request, exc: IngestionError
    ) -> JSONResponse:
        retry = getattr(exc, "retry_after", None)
        headers = (
            {"Retry-After": str(retry or 5)} if retry or exc.status == 429 else None
        )
        return error_response(request, exc.status, exc.code, exc.message, headers)

    if hosted:

        @app.exception_handler(PoolTimeout)
        async def handle_pool_timeout(
            request: Request, _exc: PoolTimeout
        ) -> JSONResponse:
            return error_response(
                request,
                429,
                "database_busy",
                "Service busy. Try again shortly.",
                {"Retry-After": "5"},
            )

    @app.exception_handler(HTTPException)
    async def handle_http_error(request: Request, exc: HTTPException) -> JSONResponse:
        try:
            message = HTTPStatus(exc.status_code).phrase
        except ValueError:
            message = "Request failed"
        return error_response(
            request, exc.status_code, f"http_{exc.status_code}", message, exc.headers
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        return error_response(
            request, 422, "validation_error", "Request validation failed"
        )

    @app.get("/healthz")
    async def health() -> HealthResponse:
        return HealthResponse()

    if hosted:

        @app.get("/readyz", include_in_schema=False)
        async def readiness(request: Request) -> dict[str, str]:
            try:
                await verify_database(request.app.state.database_sessions)
            except RuntimeError:
                raise ExplorationError(
                    503, "database_unavailable", "Service is not ready"
                ) from None
            return {"status": "ready"}

    return app
