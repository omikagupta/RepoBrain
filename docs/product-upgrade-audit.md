# RepoBrain product upgrade audit

Phase 1 is an architecture review. The proposed contracts and tables below
require approval before implementation. The review covers the React routes
and data adapters, FastAPI routes and services, PostgreSQL models and Alembic
revisions, evaluation artifacts, tests, Docker profiles, gateway and CI.

## Feature matrix

| Capability | Implementation | Full local application | Public Pages | Private / hosted prerequisites |
| --- | --- | --- | --- | --- |
| Landing, navigation, themes | Implemented. Pages and live API use separate adapters. | Workbench | Product site and read-only workbench | HTTPS gateway for a restricted Docker demo |
| GitHub import and commit pinning | Implemented for public Python source. Input is owner/name with optional ref. GitHub metadata, tree and blob validation, deduplication and bounded collection are in place. | Available | Prepared Tomli only | Auth, workspace grants, quotas and GitHub API capacity |
| Onboarding and project management | Partial. Status polling and recent browser history exist. Hosted workspace lists and removal are persisted. No first-class project lifecycle, URL form support, ZIP import or user-facing job cancellation. | Partial | Snapshot browsing | Durable jobs and workspace-owned project records proposed |
| Analysis and index preparation | Partial. Python AST, diagnostics, graph and indexes work. Local preparation uses CLI. Hosted optional preparation is off by default. | Available with preparation | Exported graph and browser index | Performance and recovery gates before enabling hosted preparation |
| Search and source | Implemented. Lexical, vector, hybrid and graph-enhanced retrieval plus pinned source windows. | All four with prepared indexes and pinned model | Independent browser token search and pinned source | Hosted lexical only. Other retrieval modes need a verified resource budget. |
| Dependency explorer | Implemented for bounded stored containment, imports and symbol imports. Graph Studio is partial. | Graph exploration | Exported graph exploration | Call and architecture projections need evidence and explicit classification |
| Repository understanding | Missing as a dedicated workspace. Graph, source and search supply building blocks. | Components only | Components only | Deterministic findings first. Optional generation adds interpretation. |
| Learning and progress | Missing. | — | — | Workspace-owned progress and evidence-linked curriculum |
| Repository assistant | Partial. Single-turn answers have structured citations and provider failure handling. | Optional configured provider | Unavailable | Hosted generation remains disabled. Conversation needs a storage model. |
| Durable sessions and bookmarks | Missing. Browser history and hosted snapshot grants cover different use cases. | — | — | Ownership, retention, stable pagination and durable storage |
| Authentication and workspace isolation | Implemented for hosted app with signed JWTs, workspace grants and persistent quotas. | Explicit single-operator mode | No login or write operations | Supabase configuration and live two-user verification remain open |
| Research and evaluation | Implemented. Frozen benchmark and preliminary findings are published. | Reproduction tools | Read-only findings | Independent annotation and semantic answer review remain open |

## Findings and priorities

1. **P0 — durable orchestration.** Ingestion uses bounded process tasks and
   expiring database leases. Shutdown attempts cleanup and another submission
   can recover stale state. Ingestion and graph/index readiness are separate.
   A unified product progress view needs persisted stage state, cancellation
   and restart recovery. Avoid stretching the existing snapshot status into
   several independent job states.
2. **P0 — provenance and ownership.** Current cross-workspace reuse is for
   immutable public GitHub snapshots. ZIP uploads may contain private material.
   Private jobs, content, identifiers, caches and exports need workspace scope.
   Existing verified GitHub links cannot be inferred for uploaded files.
   Deleting a workspace should revoke access and clean up its private objects
   without removing public snapshots still in use.
3. **P1 — evidence quality.** The AST graph supports explicit containment and
   static imports. Dynamic dispatch and observed runtime flows are outside
   that graph. Architecture summaries, inferred call targets and teaching
   material need evidence provenance and confidence labels. Missing evidence
   should produce an explicit gap in the UI.
4. **P1 — generated content and privacy.** Structural citation validation
   checks evidence identity. It cannot determine semantic support. Persisted
   history adds privacy and retention obligations. Treat imported text and
   previous answers as untrusted data, keep prompts and source out of logs,
   and make provider transmission explicit. Maintain tool-free generation.
5. **P1 — deployment.** Local quotas and simulated staging checks establish
   application controls. Public origin enforcement, repeatable zero-charge
   operation, signup email, database role/TLS configuration and recovery
   remain unverified. Render service IP rules require Scale or Enterprise.
   Supabase Free capacity and pausing constrain availability. An eligible
   operator and provider-approved configuration are prerequisites.
   [Render inbound rules](https://render.com/docs/inbound-ip-rules) ·
   [Supabase pricing](https://supabase.com/pricing) ·
   [staging evidence](saas-staging-review.md)

## Proposed architecture

Keep the modular FastAPI service, React workspace, PostgreSQL and existing
retrieval implementations. Add a project layer over snapshots and a
PostgreSQL-backed job state machine. Begin with one bounded worker under
the local Docker profile. Commit each stage and readiness marker
transactionally. Use lease tokens to fence stale workers and periodically
recover expired jobs. The HTTP API should own authorization, admission and
status. Workers should operate on an authorized project and immutable
snapshot. No new infrastructure service is required for the first slice.

Keep public snapshots content-addressed through their existing repository and
commit identity. Identify uploads by workspace and archive digest, and store
only bounded, selected source. Use a provenance discriminator for GitHub
versus upload references. Reuse source ranges for all product evidence.
Store deterministic findings separately from generated narratives. Derive
graph projections from existing analysis and create new versioned edge
artifacts only where confidence can be documented.

For new project-scoped endpoints, resolve ownership before loading content,
use the existing error envelope, and return the same not-found shape for
absent and unauthorized resources. Apply limits before background work,
paginate lists by stable cursor, and use additive migrations. Preserve all
existing routes, deployment profiles and the frozen benchmark.

## Roadmap and acceptance gates

| Milestone | Proposed data and API | Acceptance and tests |
| --- | --- | --- |
| 2A. Public GitHub project lifecycle | `projects`, `project_snapshots`, `project_jobs` with workspace, state and lease indexes. `POST/GET /api/v1/projects`, `GET/DELETE /projects/{id}`, `GET /projects/{id}/jobs/{job}` and explicit cancel/retry actions under that job. Reuse existing snapshot identities and workspace gates. | Canonical HTTPS GitHub URL or owner/name pins correctly. Persist progress across restarts. Duplicate and concurrent requests converge. Cancellation, retry and deletion preserve grants and completed data. PostgreSQL races, restart tests and a browser import-to-source journey. |
| 2B. Workspace-private ZIP | Add upload provenance, digest and workspace-scoped storage. `POST /projects/{id}/uploads` accepts bounded multipart and returns a job. Derive supported-language counts from accepted files. | Verify streaming and expanded byte/file limits, invalid archives, path and file type checks, ownership isolation, cleanup after cancellation, and zero execution of uploaded code. |
| 3. Project Understander | Versioned `project_findings` keyed by snapshot and analyzer. `GET /projects/{id}/understanding` returns typed findings, evidence spans, coverage and uncertainty. Optional interpretations after deterministic acceptance. | Fixtures cover directory structure, entry points, imports, API handlers and data access. Every technical finding has source evidence or explicit uncertainty. Verify ranges against pinned files. |
| 4. Learning | Versioned curriculum derived from findings and dependency components. Workspace-owned `learning_progress` keyed by user, snapshot and lesson version. `GET /projects/{id}/learning`, `PUT /projects/{id}/learning/progress/{lesson}`. | Stable ordering through cycles, three explanation levels, linked exercises and interview questions, persist/resume, isolation and deletion. |
| 5. Graph Studio | Extend bounded graph reads with view and edge-confidence parameters. Use the existing graph schema for projections. A separate versioned analysis artifact is conditional on inferred edges. | File/module/class views work with filters and keyboard controls. Export the selected bounded graph with provenance. Test cycles, truncation, stale queries and uncertain Python calls. |
| 6–7. Assistant and sessions | Land the session schema before persistent follow-ups. `sessions`, ordered messages, citation references and bookmarks with workspace ownership and retention. `POST/GET /projects/{id}/sessions`, `GET/PATCH/DELETE /sessions/{id}`, paginated messages and an explicit turn endpoint. | All four retrieval modes continue to work locally. History survives restart and preserves citations. Test unsupported claims, provider bounds, cross-user access, concurrent turns, deletion and redaction. Hosted generation stays disabled. |
| 8. Product integration | Compose dashboard, import, understander, learning, studio, assistant, source, history, research and settings around existing routes and components. | Keyboard and mobile use, error and empty states, reload/resume, visible controls tied to supported behavior. Pages remains a distinct read-only demo. |
| 9. Production verification | Add no schema until a demonstrated gap requires it. Define logging, readiness, backup/restore and migration gates in CI and runbooks. | End-to-end local import through analysis, graph, AI with a deterministic test provider, and session restore. Repeat with disposable PostgreSQL, exercise isolation/recovery and measure realistic resource usage. |
| 10. Deployment decision | Keep GitHub Pages. Retest local, private staging and public production as separate profiles. | An eligible operator must verify origin protection, provider terms, cost ceilings, PostgreSQL TLS/grants and restores, email, AI costs and resource ceilings before inviting public users. No provisioning without approval. |

API paths in the table use the `/api/v1` prefix. Earlier milestone contracts
remain supported. Each slice gets its own PR, migrations where required,
integration evidence and a review gate.

## Research baseline

Preserve all 800 frozen attempts and the 600 successful measured runs.
For the 24 cross-file questions, graph enhancement had a +1.39 percentage-point
mean Evidence Recall@10 difference against hybrid RRF, with a paired 95%
interval from −6.94 to +9.72 points and +25.59 ms median latency. The recall
comparison remains inconclusive. New algorithms require separate versioned
evaluation data and a report that distinguishes retrieval and answer quality.
[Research report](research-report.md)
