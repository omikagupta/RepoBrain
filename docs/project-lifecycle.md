# Public GitHub project lifecycle

Open **Projects** in the full local workbench. Enter a public GitHub
repository URL or an owner/name and optionally a branch, tag or full
commit. The dashboard stores the project in PostgreSQL and reports the
current preparation stage. Once ready, **Open workbench** opens the pinned
snapshot with its graph, source and lexical index.

Start using the normal Compose commands in the README. Apply
`alembic upgrade head` before serving the new backend. Revision
`0008_project_lifecycle` adds projects and their latest preparation jobs.
Existing snapshots and workspace grants carry forward. The default local
profile assigns new projects to a single local operator workspace.

## API and lifecycle

- `GET /api/v1/projects?q=...` searches the current workspace by title
  and repository. It returns at most 100 records.
- `POST /api/v1/projects` enqueues a project and returns 202. The same
  workspace, normalized repository and requested ref return the existing
  project. Different refs may produce separate projects that share the
  same immutable snapshot.
- `GET /api/v1/projects/{id}` returns the current job stage.
- `POST /api/v1/projects/{id}/rename` updates the title.
- `POST /api/v1/projects/{id}/jobs/cancel` stops advancing the project.
  A shared ingestion or current immutable preparation step can finish.
  `POST /api/v1/projects/{id}/jobs/retry` queues failed or cancelled work.
- `DELETE /api/v1/projects/{id}` removes a settled project and its job.
  Existing workspace repository grants and shared snapshots are retained.
  Hosted operators can revoke a repository grant in Workspace settings.

A PostgreSQL session lock serializes active preparation across instances,
including when cleanup runs past the ten-minute lease. An enabled worker
uses one dedicated database connection for that lock without holding an
open transaction. For hosted deployments this connection is additional
to the regular application pool. Use a direct or session-pooled connection.
The nine-minute process budget starts before the durable claim. Job
updates are fenced by the claimed token and deadline. A graceful shutdown
releases the lease. After a hard stop, the remaining lease can delay a
retry by up to ten minutes. Graph and lexical preparation are idempotent
and can reuse already committed results. Retry reuses the pinned SHA once
a snapshot has been recorded. If shutdown occurs before that first
handoff, the original ref can be resolved again.

Hosted routes require JWT authentication and an existing workspace.
New hosted projects are accepted only when the existing optional hosted
index-preparation setting is enabled. Hosted imports use the existing
repository, per-owner, global, file and daily-ingestion limits. A
retry that needs another upstream submission uses the normal quota.
Hosted automatic preparation remains disabled by default.

The worker prepares graph and lexical indexes. Local vector-based modes
retain the existing optional model and vector index workflow. The
GitHub Pages build retains its read-only Tomli workbench. This milestone
accepts public GitHub Python repositories and does not execute their code.

## Verification

The PostgreSQL lifecycle test uses two distinct simulated public GitHub
repositories while exercising the production ingestion path. The browser
smoke uses the production frontend and real database with deterministic
upstream fixtures.

A separate disposable database also completed two imports through the live
GitHub API. The Tomli snapshot at `43a86ade8b795c6ef9b4ec53372a607cd1ed426f`
produced 94 graph nodes and 101 edges. Humanize at
`a95004512dde4e8f0269946bb4af754382347441` produced 128 nodes and 155 edges.
