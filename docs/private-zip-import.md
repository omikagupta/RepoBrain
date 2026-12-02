# Private ZIP import

Apply migration `0009_private_uploads` before starting the updated local
backend. In the loopback development stack, enable uploads explicitly and
rebuild the backend and frontend.

```powershell
$env:REPOBRAIN_ZIP_IMPORT_ENABLED = 'true'
docker compose up -d --wait db
docker compose run --rm --no-deps backend alembic upgrade head
if ($LASTEXITCODE) { throw 'Migration failed' }
docker compose -f compose.yaml -f compose.frontend.yaml up -d --build --wait
```

Open Projects, name the project and select or drop a ZIP. The browser reports
transferred bytes. Once stored, the existing project worker reports actual graph
and lexical preparation stages. Open the workbench to explore the resulting
graph, source and search results. Only UTF-8 Python files are indexed. The
overview reports skipped entries, which include directories and unsupported or
excluded files. Local vector indexes still require the existing optional CLI
and pinned model. AI generation is disabled for uploaded snapshots, keeping
their contents out of the generation provider.

The API streams a raw `application/zip` body to
`POST /api/v1/projects/upload?name=...`. Admission allows one upload per
process. Storage and project quotas are enforced transactionally. The
default limits are 4 MiB compressed, 16 MiB declared expanded size,
500 archive entries, 200 retained files, 256 KiB per file, 4 MiB retained
source and 10 retained upload snapshots. Environment variables
`REPOBRAIN_ZIP_UPLOAD_BYTES`, `REPOBRAIN_ZIP_EXPANDED_BYTES`,
`REPOBRAIN_ZIP_MAX_ENTRIES` and `REPOBRAIN_ZIP_SNAPSHOT_LIMIT` configure
archive quotas. Existing ingestion settings control retained files and bytes.
The parser also enforces a 100:1 ratio, validates paths and rejects duplicate,
encrypted and unsupported entries. Naming exclusions are not secret detection.

No raw archive or extracted files are written to temporary disk. A failed
validation leaves no project. Database writes publish selected files and
the queued job atomically. A disconnected browser can lose the final
acknowledgement, so check Projects before retrying. Equal normalized paths
and source bytes deduplicate within the operator workspace. The digest is a
SHA-256 of the retained source inventory. The workbench displays it as an
upload digest without a GitHub permalink.

The local profile is a trusted single-operator boundary. Keep it bound to
loopback. Hosted mode rejects uploaded snapshots and upload requests.
The private Compose profile disables uploads, and its HTTPS gateway marks
requests so the API excludes private snapshots even if the database is
shared. Keep the demos on isolated databases with approved public snapshots.
GitHub Pages builds only from checked-in public data. Do not export a private
database or workbench response into Pages or the evaluation corpus.

Upload projects persist until explicitly deleted. Cancel active preparation
and wait for its lease to release before deleting. Deletion removes the
private snapshot and its derived data by cascade. Public GitHub snapshots
use their existing lifecycle. Existing backups can contain the stored
source and require separate retention and access controls.
