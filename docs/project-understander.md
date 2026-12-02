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
