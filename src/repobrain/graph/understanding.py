"""Read-only, bounded explanations derived from snapshot evidence."""

import ast
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from repobrain.database.models import GraphEdge, GraphNode, SourceFile
from repobrain.graph.exploration import (
    Identity,
    NodeView,
    load_snapshot,
    node_query,
    node_view,
    require_graph,
)


class Span(BaseModel):
    path: str
    line: int


class Observation(Span):
    text: str


class Connection(Span):
    source: str
    target: str
    relationship: str


class Understanding(Identity):
    files: list[str]
    file_count: int
    node_count: int
    edge_count: int
    diagnostics: int
    symbols: list[NodeView]
    relationships: list[Connection]
    entry_candidates: list[Span]
    imports: list[Observation]
    descriptions: list[Observation]
    sampled_files: int


def observe(
    files: list[tuple[str, str]],
) -> tuple[list[Observation], list[Observation]]:
    imports: dict[str, Observation] = {}
    descriptions: list[Observation] = []
    for path, source in files:
        try:
            tree = ast.parse(source)
        except (SyntaxError, ValueError, RecursionError):
            continue
        if len(descriptions) < 5 and tree.body:
            statement = tree.body[0]
            description = ast.get_docstring(tree)
            if description:
                descriptions.append(
                    Observation(
                        path=path, line=statement.lineno, text=description[:300]
                    )
                )
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                names = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom):
                prefix = "." * node.level
                names = (
                    [prefix + node.module]
                    if node.module
                    else [prefix + alias.name for alias in node.names]
                )
            else:
                continue
            for name in names:
                if len(imports) < 30 and name not in imports:
                    imports[name] = Observation(
                        path=path, line=node.lineno, text=name[:200]
                    )
    return list(imports.values()), descriptions


async def understand(
    session: AsyncSession, snapshot_id: UUID, *, release_transaction: bool = True
) -> Understanding:
    snapshot = await load_snapshot(session, snapshot_id)
    _, node_count, edge_count, diagnostics = require_graph(snapshot)
    metadata = select(SourceFile.path).where(SourceFile.snapshot_id == snapshot_id)
    files = list(await session.scalars(metadata.order_by(SourceFile.path).limit(100)))
    count = await session.scalar(
        select(func.count())
        .select_from(SourceFile)
        .where(SourceFile.snapshot_id == snapshot_id)
    )
    nodes = node_query(snapshot_id)
    symbols = [
        node_view(node, path)
        for node, path in (
            await session.execute(
                nodes.where(GraphNode.kind != "module")
                .order_by(GraphNode.stable_key)
                .limit(30)
            )
        )
    ]
    # Reuse the snapshot-scoped join for endpoints. Resolve the bounded
    # relationship sample with one lookup and omit uncitable edges.
    edges = list(
        await session.scalars(
            select(GraphEdge)
            .where(
                GraphEdge.snapshot_id == snapshot_id,
                GraphEdge.relationship.in_(("IMPORTS", "IMPORTS_SYMBOL")),
                GraphEdge.line.is_not(None),
            )
            .order_by(GraphEdge.stable_key)
            .limit(24)
        )
    )
    ids = {node_id for edge in edges for node_id in (edge.source_id, edge.target_id)}
    by_id = {
        node.id: (node.qualified_name, path)
        for node, path in (await session.execute(nodes.where(GraphNode.id.in_(ids))))
    }
    relationships = [
        Connection(
            path=by_id[edge.source_id][1],
            line=edge.line,
            source=by_id[edge.source_id][0],
            target=by_id[edge.target_id][0],
            relationship=edge.relationship,
        )
        for edge in edges
        if edge.line is not None and edge.source_id in by_id and edge.target_id in by_id
    ]
    selected = (
        (
            await session.execute(
                select(SourceFile.path, SourceFile.content)
                .where(
                    SourceFile.snapshot_id == snapshot_id,
                    SourceFile.language == "python",
                    func.octet_length(SourceFile.content) <= 32768,
                )
                .order_by(SourceFile.path)
                .limit(12)
            )
        )
        .tuples()
        .all()
    )
    if release_transaction:
        await session.rollback()
    imports, descriptions = await run_in_threadpool(
        observe, [(path, source) for path, source in selected]
    )
    return Understanding(
        **snapshot.identity.model_dump(),
        files=files,
        file_count=count or 0,
        node_count=node_count,
        edge_count=edge_count,
        diagnostics=diagnostics,
        symbols=symbols,
        relationships=relationships,
        entry_candidates=[
            Span(path=path, line=1)
            for path in files
            if path.rsplit("/", 1)[-1] in {"__main__.py", "main.py", "cli.py", "app.py"}
        ],
        imports=imports,
        descriptions=descriptions,
        sampled_files=len(selected),
    )
