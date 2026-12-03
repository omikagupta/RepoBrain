# Project Understander

Open **Project Understander** from a completed GitHub or local ZIP snapshot
with a prepared dependency graph. The page reads the existing snapshot
inventory and AST graph. Selecting a citation opens Source Explorer at the
stored path and line. ZIP references remain local.

`GET /api/v1/snapshots/{snapshot_id}/understanding` uses the graph router's
authorization and the hosted graph-read quota. It returns the stored file
and graph counts, up to 100 sorted paths, 30 AST symbols, and 24 resolved
import edges. It samples up to 12 Python files of at most 32 KiB each for
module docstring excerpts and import statements. No source is executed,
sent to a generation provider, or included in public Pages exports.

The inventory and AST observations describe stored evidence. Conventional
entry filenames and import ordering are reading cues. The service does
not determine the deployed entry point, runtime execution order, installed
dependency versions, or project-wide purpose. Module descriptions are
source excerpts and can be inaccurate. There are no schema changes.

## Optional AI explanation

For a local public GitHub snapshot with a prepared graph and lexical index,
select **Generate AI Explanation**. Configure a generation provider using
the existing grounded-answer settings. The static analysis stays available
if generation is unconfigured or fails. Uploaded ZIP snapshots, hosted
mode, and read-only demos cannot use this action.

`POST /api/v1/snapshots/{snapshot_id}/understanding/explanation` uses a fixed
question about purpose, architecture, responsibilities, interactions, entry
points, inferred flow and reading order. It selects up to 16 canonical
lexical-index chunks, one per file, prioritizing module descriptions,
conventional entry filenames and resolved import sites before sampled
paths. The existing answer context and provider limits still apply,
including 12 chunks, 32 KiB of serialized evidence, the configured
generation timeout and at most 1,500 output tokens.

The configured provider receives excerpts of public source as untrusted
data, without tools. The server validates citation IDs against the exact
material sent to the provider. Observations and inferences are labeled,
and unknowns appear as limitations. Structural citation validation cannot
establish that an explanation is factually correct or that its proposed
execution flow occurs at runtime.

Phase 3A merged in PR #19 with passing CI. No independent review approval
is recorded for that PR.

## Learning progress

Run `uv run alembic upgrade head` before starting a build that includes
migration `0010_learning_progress`. Complete lessons in **Learning** and
save an exact source line in **Source Explorer**. Resume restores the saved
lesson and difficulty. Reset clears completion and reading position while
keeping bookmarks. Each workspace can save up to 100 bookmarks per snapshot.

The database stores no generated lesson text. Learning data follows the
workspace and immutable snapshot. Deleting a private ZIP project cascades
to its progress and bookmarks. Removing hosted repository access clears
only that workspace's learning data. Deleting a project record alone can
retain learning data for a shared snapshot that remains accessible.
