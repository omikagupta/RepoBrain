# Production readiness

## Confirmed fixes

- Unexpected application errors retain the request ID and exception type in
  structured logs without serializing exception messages or tracebacks.
  Streaming failures terminate the response with a sanitized exception.
- Submitting a graph or search question draft removes it from the current URL.
  Opening a different saved conversation discards the old draft. A request
  that fails can still be retried with its original submission.
- The frontend lockfile moves the development-only `cross-spawn` dependency
  from 7.0.6 to 7.1.2 for GHSA-ghv9-86vm-4v8m. Both the resulting npm audit
  and the locked Python runtime audit reported zero known vulnerabilities.
  These checks do not cover operating-system packages or image layers.

## Verification scope

The release gates exercise workspace ownership, JWT and origin validation,
hosted startup, private ZIP import and deletion, read-only demo boundaries,
grounded answer validation, atomic session revisions, worker recovery, and
the production-image graph smoke. The browser journey uses deterministic
GitHub and generation fixtures with disposable PostgreSQL. Structural
citation checks establish source identity. Semantic support still requires
review, and prompt injection remains possible in model output.

The frozen retrieval audit independently verified 800 attempts, including
600 measured attempts and zero failures in the saved experiment.

## Local baseline

Windows host, Docker Desktop Linux containers, pinned two-file browser
fixture, loopback HTTP. Each route received one warm-up request followed by
30 sequential requests. Times include HTTP and client overhead. P95 uses
the nearest rank. This was a baseline before the fixes.

| Route | Median | P95 |
| --- | ---: | ---: |
| Lexical search for `read_file` | 11.86 ms | 14.31 ms |
| Two-hop graph neighborhood | 13.51 ms | 15.65 ms |
| Pinned source window | 9.51 ms | 12.80 ms |

Docker reported 106.4 MiB for the test backend and 87.83 MiB for PostgreSQL
after the requests. These are point-in-time readings from the disposable
browser stack. Peak memory, production image memory under sustained load,
query plans on large datasets, and hosted capacity remain unmeasured here.
The fixture does not establish a database bottleneck or a speedup.

## Deployment blockers

- Before exposing a hosted origin, verify that direct-origin access cannot
  bypass the approved edge controls. Keep hosted generation disabled.
- Verify eligible provider access, TLS hostname validation, Auth redirects,
  role grants, and an encrypted backup and restore in isolated live staging.
  Local fixture checks cannot establish these provider guarantees.

## Migration and recovery

Back up before upgrading. Run `uv run alembic upgrade head` as the migration
operator, then `uv run alembic check` against the migrated database. Verify
`/healthz` and `/readyz` before accepting traffic. This phase adds no migration.
Follow the [deployment runbook](saas-deployment.md) for encrypted
archive creation, isolated restore verification, and rollback decisions.
On migration failure, stop the rollout and diagnose the failure against an
isolated restore before any destructive action. A database-only backup does
not capture Auth configuration or external settings.

## Non-blocking limitations and future work

- Browser cancellation can leave provider computation running. Existing
  generation timeouts and concurrency limits still apply.
- Add production-scale query-plan sampling, managed database outage drills,
  and ongoing container-image advisory scans before evaluating public capacity.
