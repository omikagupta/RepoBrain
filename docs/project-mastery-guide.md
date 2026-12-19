# RepoBrain project mastery guide

Start with the public Tomli demo to learn the reading workflow. Use the
[local workspace](../README.md#run-the-repobrain-workspace) to study writes,
authorization, and background work. Paths below are relative to the repository
root. Route and storage descriptions are based on the implementation.

## Navigation map

On Pages, start at **Explore a sample project** or **Import a GitHub repository**.
In the local full stack, start at Projects. Snapshot tools is the manual route
for opening an existing UUID, checking an ingestion, or importing source
without the project preparation workflow. Code Search starts with keyword
matching. The mode selector lets you choose an advanced ranking when its
required indexes and model are available.

| URL | Component in frontend/src | Purpose and controls |
| --- | --- | --- |
| / (Pages) | features/landing.tsx · LandingPage; features/sampleWorkspace.tsx · SamplePreview | Open the sample or import a repository. Preview real numbered source, stored imports and keyword matches. |
| /import (Pages) | features/githubImport.tsx · GitHubImportPage | Import a supported public repository and optional ref, cancel analysis, reopen a saved snapshot or delete browser-local data. |
| /workbench (Pages) | app.tsx · Home | Opens the approved snapshot. Back to landing page returns to the product site. |
| / (local or hosted) | features/workspaceDashboard.tsx · WorkspaceDashboard | Start an import, reopen a project or recent snapshot, resume learning, or reopen a conversation. Hosted mode adds WorkspacePage from features/workspace.tsx for workspace provisioning, logout and removal. |
| /projects | features/projects.tsx · ProjectsPage | Search saved projects, submit a GitHub URL and ref, upload an enabled private ZIP, open completed work, rename, cancel, retry, or delete. |
| /repositories and /snapshots/:id/repository | features/repository.tsx · RepositoryPage | Snapshot tools. Reopen by UUID or from recent history, or submit manual ingestion. In read-only mode it lists approved snapshots. |
| /snapshots/:id and /snapshots/:id/overview | app.tsx · SnapshotRoute; features/sampleWorkspace.tsx · SampleOverview; features/repository.tsx · Overview | Use suggested sample actions, read browser import coverage and recommendations, or inspect full-stack readiness. |
| /snapshots/:id/understanding | features/understanding.tsx · Understander | Read observed imports, inventory and inferred entry points. Open citations, jump to learning, or explicitly request an eligible AI explanation. |
| /snapshots/:id/learning | features/learning.tsx · Learning and GeneratedLesson | Select a unit and difficulty, navigate lessons, mark completion, resume or reset progress, open or remove bookmarks, and explicitly generate a lesson when enabled. |
| /snapshots/:id/search | features/retrieval.tsx · SearchPage | Enter a query, select a supported ranking mode and result limit, submit or cancel, inspect excerpts, and open source or draft a question when permitted. |
| /snapshots/:id/graph | features/graph.tsx · GraphPage | Filter by name, file and kind. Select a node, change direction, depth and relationship types, expand/collapse, fit/reset, find a directed path, inspect evidence or export the visible view. |
| /snapshots/:id/source | features/source.tsx · SourcePage | Pick a file, inspect exact lines, open a pinned GitHub link where available, and save a line bookmark when writes are allowed. |
| /snapshots/:id/answers | features/retrieval.tsx · SavedAnswers and Conversation | Open, create, rename or delete a session. Ask, cancel, retry, edit or regenerate the latest question, copy a result and inspect cited source. |
| /conversations | features/sessionLibrary.tsx · SessionLibrary | Search, filter, sort, paginate, pin, archive/restore, reopen, and export individual sessions locally. |
| /research and /snapshots/:id/research | features/research.tsx · ResearchPage | Read frozen measurements, uncertainty and limitations. |

The shared shell in frontend/src/app.tsx switches snapshots with the repository
selector, tracks the current page in breadcrumbs, and stores theme and sidebar
preferences in the browser. Hosted authentication wraps routes in AuthBoundary
in frontend/src/features/auth.tsx. Unknown routes return to the app entry.

## Trace each feature

Paths in the API column are relative to /api/v1. S means /snapshots/:id.
Browser calls are in frontend/src/api/client.ts. Pages uses frontend/src/api/pages.ts
to read approved static data for search, graph and source, with no mutation API.

| Feature | HTTP calls | Handler and flow | Storage operations |
| --- | --- | --- | --- |
| Hosted access | Supabase Auth, GET/POST/DELETE /workspace, DELETE /workspace/repositories/:id and /workspace/account | src/repobrain/tenancy.py · authenticated validates via Tokens, protect checks workspace access, provision and remove handle lifecycle. | Read or write saas_users, workspaces and workspace_snapshots. usage_windows tracks quotas. |
| Project intake | GET/POST /projects, GET /projects/:id, POST /projects/:id/rename, POST /projects/:id/jobs/:action, DELETE /projects/:id | src/repobrain/projects.py · list_projects, create_project, get_project, rename_project, change_job, delete_project. ProjectWorker.claim and prepare/process in project_worker.py claim jobs and prepare snapshots. | Insert/update projects and project_jobs. Ingestion persists repositories, repository_snapshots and source_files. Worker preparation writes graph and lexical artifacts. |
| ZIP intake | GET /projects/upload-policy, POST /projects/upload | projects.py · upload_policy and upload_project validate policy and process an untrusted archive. | Store private snapshot and source rows alongside project/job state. Ownership gates use workspace links. |
| Manual ingestion | POST /repositories/ingestions, GET /ingestions/:id | ingestion/routes.py calls IngestionService. useSnapshot in repository.tsx polls active jobs. | Read or persist repositories, repository_snapshots and source_files. |
| Readiness and architecture | GET S/readiness, S/graph and S/understanding | search/readiness.py · readiness; graph/routes.py · graph_summary and understanding call graph/understanding.py · understand for static findings. | Read snapshot, source, graph and index markers. |
| Lessons and bookmarks | GET/POST S/learning, POST S/learning/generate | learning.py · get_learning, change_learning and learning_state. answers/routes.py · generate_lesson calls answer_question for optional generation. | Read/upsert learning_progress and validate locations against source_files before writing source_bookmarks. |
| Search | GET S/search/lexical, /vector, /hybrid or /graph-enhanced | search/routes.py · search, semantic_search, fused_search, graph_enhanced_search. Expansion reuses stored static edges. | Read source_chunks and search_indexes. Semantic modes read vector_indexes and chunk_embeddings. |
| Graph and source | GET S/nodes, S/neighborhood and S/source | graph/routes.py · nodes, graph_neighborhood and source use graph/exploration.py. Graph Studio derives paths from bounded data and exports locally. | Read graph_nodes, graph_edges and source_files for the selected snapshot. |
| AI answers | POST S/answer, S/conversation/answer, S/understanding/explanation, S/learning/generate | answers/routes.py · answer, follow_up, explain_project, generate_lesson and answer_question. Retrieve and materialize evidence, release the read transaction, invoke the configured provider, validate output and resolve citation IDs. | Read retrieval artifacts and source evidence. Standalone generation does not create a saved turn. |
| Saved conversation | GET/POST S/sessions, GET/DELETE S/sessions/:chat, POST S/sessions/:chat/title, /organization and /turns, GET /session-library | answers/sessions.py · list_sessions, create_session, read_session, delete_session, rename_session, organize, create_turn and library. sessionExport downloads authorized data in the browser. | Read/update chat_sessions. A turn write requires a valid answer, matching revision and idempotency checks. |
| Research | Static report data | ResearchPage renders committed benchmark values and limitations. | No database write. |

## Engineering study path

Use the public demo for the first five sections. Use disposable local fixtures
for the full-stack sections. The route and storage table above is a reference
for tracing requests while you work.

### React routes and evidence navigation

- **Code and flow** — `frontend/src/main.tsx` chooses the router.
  `frontend/src/app.tsx` mounts the snapshot route, which hands its ID to
  `features/source.tsx`, `features/graph.tsx` or `features/retrieval.tsx`.
  `features/sampleWorkspace.tsx` links the prepared example into those same views.
- **Decision and failure** — Pages uses hash routes for static hosting. A pinned
  file path and line travel in the URL. A deleted import can leave an old link
  with an unavailable snapshot.
- **Interview** — Why keep the snapshot ID in the route? It scopes fetches,
  cache keys and evidence links so switching views keeps the selected data.
- **Exercise** — Open a source citation, change files, go Back and reload.
  Trace the URL parameters to the Source Explorer request.

### GitHub pinning and integrity

- **Code and flow** — `frontend/src/api/githubImport.ts` resolves a ref, gets
  the selected commit's tree, checks its license blob, and streams source
  blobs. `src/repobrain/ingestion/github.py` handles the separate server-side
  GitHub path.
- **Decision and failure** — Tree hashes identify source blobs. Saved SHA-256
  digests let restore detect local source corruption. Rate limits, truncation,
  a hash mismatch and unapproved license classification interrupt import.
- **Interview** — Why use both hashes? Git's object ID binds delivered bytes
  to the tree entry. The stored digest checks that those retained bytes
  still match after browser persistence.
- **Exercise** — In a mocked Pages test, change one byte in a raw blob while
  keeping the declared size. Predict the error and inspect saved snapshots.

### Tree-sitter and worker cancellation

- **Code and flow** — `frontend/src/api/analyzeBrowser.ts` starts the worker.
  `browser.worker.ts` checks budgets and dispatches to `pythonAnalysis.ts`,
  `scriptAnalysis.ts`, `javaAnalysis.ts` and `cAnalysis.ts`.
- **Decision and failure** — Pinned WASM grammars parse text away from the
  main thread. File, byte, syntax visit and graph caps bound work. Cancellation
  and the analysis deadline terminate the worker. Parser failures can leave
  readable files with limited graph information.
- **Interview** — Why terminate the worker? A message that asks it to stop
  can sit behind a synchronous parser operation. Termination stops that context.
- **Exercise** — Run the Pages test that holds a WASM request. Trace what
  happens to storage after cancelling the import.

### Graph construction and dependency resolution

- **Code and flow** — The browser adapters emit snapshot-scoped nodes and
  edges with source lines. `frontend/src/api/pages.ts` traverses the saved
  neighborhood. The full stack builds Python AST graphs in
  `src/repobrain/graph/analyzer.py` and persists through `graph/service.py`.
- **Decision and failure** — Resolve against retained files under explicit
  language rules. Ambiguous, external and unsupported references can leave
  diagnostics without edges. A bounded neighborhood can also omit valid edges.
- **Interview** — What does a reported import prove? It is a static source
  match under the adapter's rules. Execution and runtime resolution require
  evidence outside that graph.
- **Exercise** — Add a second matching module to a fixture, confirm the
  ambiguity, and compare it with the original single-match graph.

### IndexedDB persistence

- **Code and flow** — `frontend/src/api/browserStorage.ts` validates source
  and graph shape, commits the completed snapshot, and rechecks digests on
  restore. `browserAnalysis.ts` defines versioned keys.
- **Decision and failure** — Publish one complete record in a transaction.
  A cancellation can abort publication. Eviction, corruption and analyzer
  changes can require re-importing.
- **Interview** — Why version by retained language profile? A new analyzer
  needs a fresh result while unaffected language profiles keep reopening.
- **Exercise** — Run the IndexedDB rollback or malformed graph fixture.
  Explain why a failed replacement leaves the older snapshot available.

### FastAPI and PostgreSQL

- **Code and flow** — `src/repobrain/main.py` exposes `create_app`.
  `settings.py` validates configuration. `database/connection.py` creates
  async sessions, `database/models.py` defines persisted objects, and Alembic
  upgrades the schema. Routes separate tenancy checks from graph, search and
  answer operations.
- **Decision and failure** — Relational constraints protect snapshot-scoped
  metadata. PostgreSQL holds source and lexical indexes; pgvector stores
  embeddings. Connection limits, schema mismatch and missing indexes can
  prevent requests from completing. Process health alone only establishes
  that the HTTP service responds.
- **Interview** — What is the difference between health and readiness?
  Health can respond without touching storage. Ready-to-search needs a snapshot
  and its required index markers.
- **Exercise** — In disposable PostgreSQL, run migrations and compare a
  healthy API with a snapshot whose index is still unprepared.

### Background jobs and concurrency

- **Code and flow** — `src/repobrain/projects.py` stores project operations.
  `project_worker.py` claims leases, prepares snapshots, and checks the
  claim token before publishing. `answers/sessions.py` uses a revision check
  and deduplication when saving a turn.
- **Decision and failure** — Database state survives a restart. Work can
  outlive a cancelled or superseded claim, so publishing must check ownership.
  A retry can repeat work without publishing duplicate state.
- **Interview** — Why use fencing with a lease? Expiry admits a new worker,
  and a token prevents the original worker from committing late results.
- **Exercise** — Find a worker concurrency test. Identify the transaction
  that would be unsafe if the fencing comparison were removed.

### Retrieval and evaluation

- **Code and flow** — `src/repobrain/search/service.py` ranks full-text
  candidates; `vector.py` ranks cosine candidates. `hybrid.py` fuses ranks.
  `graph_enhanced.py` adds bounded graph candidates. `evaluation/audit_run.py`
  verifies the shipped run against frozen inputs.
- **Decision and failure** — Return pinned evidence with comparable ranks.
  Missing embeddings or an index disable modes that require them. Graph
  expansion can add latency without reliably increasing recall.
- **Interview** — Why report a paired interval? Each method answers the same
  questions. Comparing per-question differences accounts for their shared
  difficulty on this benchmark.
- **Exercise** — Run the audit, compare repository rows, and explain why the
  aggregate result cannot establish a universal quality improvement.

### Security, scaling and trade-offs

- **Code and flow** — `src/repobrain/tenancy.py` checks hosted identity and
  snapshot access. `hosted_bounds.py` and `quotas.py` constrain work.
  `frontend/src/api/validation.ts` validates displayed source links.
  `answers/evidence.py` validates citation IDs for optional generation.
- **Decision and failure** — Public Pages exposes static assets and uses
  anonymous GitHub limits. The full stack is local/private. Its authorization
  and quota tests exercise server boundaries, while public staging still
  needs verified origin enforcement, abuse controls and recovery.
- **Interview** — Is a valid citation proof of a correct answer? It establishes
  that the reference belongs to supplied source. Semantic support needs review.
- **Exercise** — Trace a cross-workspace access test, then identify the
  different boundary that rejects a browser source URL with the wrong host.

## Interview practice and exercises

| Topic | Explain in an interview | Practice in a disposable environment |
| --- | --- | --- |
| Import and worker | Why do commit pinning, leases and fencing solve different problems? A SHA pins content. A lease allows recovery and fencing prevents stale publication. | Trace a submitted project ID through claim, ingestion, analysis and index preparation. Explain which status survives a restart. |
| ZIP and workspace | Why validate archive paths before storing them? Canonicalization prevents unsafe paths and ambiguous file identities. Ownership checks protect private snapshots on later reads. | Trace a ZIP policy check and identify the code that associates a private snapshot with its workspace. |
| Understanding and learning | Which findings can the AST prove? Definitions and stored locations are observable. Entry points and reading order can be heuristics. | Follow one citation to the parser source and trace completion from the UI through change_learning. |
| Search | Why use rank fusion? Lexical scores and cosine similarities have different scales. RRF combines rank positions. | Run the same identifier in two prepared retrieval modes and explain a ranking difference using the retrieved evidence. |
| Graph and source | How does a bounded directed search differ from knowing no path exists? Limits can stop exploration before reaching a real connection. | Expand a graph near its display limit, open a node excerpt, and explain the difference between a directed import and a runtime call. |
| Answers and sessions | Why validate citations before writing a turn? Failed output must leave history intact. Revision checks handle concurrent edits. | Use the deterministic browser fixture, reopen a cited turn, then trace create_turn and the expected-revision predicate. |
| Auth and quotas | Why do JWT checks, object ownership and quotas all matter? They answer who is calling, what they can access and how much work they can trigger. | Read protect and one owner-scoped query. Locate the matching isolation test and explain its expected status. |
| Research | What does a paired interval crossing zero imply here? The observed cross-file recall advantage is inconclusive on this preliminary dataset. | Read the frozen results and explain recall, latency and annotation limitations without claiming semantic answer accuracy. |

For more questions see the [interview guide](interview-guide.md). The public
Pages demo supports static Tomli search, source, graph and research. The local
app adds persistent projects, learning and optional generation. Hosted
generation and private ZIP imports remain disabled, and public full-stack
deployment is blocked. Provider configuration is a capability signal, so
generation can still time out or fail validation.


## Public sample and workbench

Start on the homepage with **Explore a sample project** or **Import a GitHub
repository**. The sample is Tomli at the pinned commit in
frontend/pages-data/snapshot.json. There is no login or backend dependency
for this path.

1. LandingPage in frontend/src/features/landing.tsx renders SamplePreview
   from frontend/src/features/sampleWorkspace.tsx. Its Source tab displays
   numbered lines from parse_value, Connections lists saved imports with
   source links, and Search runs the browser keyword matcher as you submit
   queries. useSample reads the prepared identity, graph and source through
   frontend/src/api/pages.ts. The preview and SampleOverview share its cached
   data.
2. On the overview, **Read the parser** opens a pinned file and line,
   **Follow parser imports** opens the selected module in the existing graph,
   and **Search for parse_value** fills the existing search form. Submit the
   search to load matches. Source Explorer links back to a graph filtered to
   the displayed file. Refresh a linked source or graph view to check how
   the path, line and selected node are represented in the URL.
3. useWorkbenchTheme in frontend/src/features/workbenchTheme.ts shares
   the local theme preference between the homepage and workbench. The
   browser workbench uses the same routes and data adapters after import.

Try reading an import in the sample before opening the project documentation.
Compare the graph’s match with the actual source line and explain what it
establishes about the saved files.

## Browser import and analysis

For a reproducible beginner walkthrough, open the Tomli sample, follow a
static import to its pinned source, switch to Analyse, then return to Learn
and resume an unchecked step. Getting Started links to documented setup
evidence. The browser records only progress you mark. See the
[V2 public release audit](v2-public-release-audit.md) for the exact
walkthrough commands, screenshots and measured browser results.

The public site opens at Home. Explore repositories uses `/import`, My
repositories uses `/my-repositories`, and Help uses `/help`. Both the importer
and saved library use `GitHubImportPage` in
`frontend/src/features/githubImport.tsx`.

After import, the repository overview links to Learn and Analyse under
`/snapshots/:id/`. `PublicLearn` and `PublicAnalyse` in
`frontend/src/features/publicModes.tsx` read the same snapshot. Learn uses
`browserGuide` for a suggested reading order and sends the path and line to
Source Explorer. The optional `mode=learn` parameter keeps Learn selected
while reading. Analyse links to the existing source, graph and search views,
and opens import diagnostics through `overview?details=diagnostics`.
Mode changes use normal links, so browser history and refresh preserve the
snapshot and mode without fetching or parsing the repository again.

### Documentation-grounded Learn mode

After the pinned license check and source fetch, `importGitHub` in
`frontend/src/api/githubImport.ts` reads an allowlist of root README and
CONTRIBUTING files, optional `.github/CONTRIBUTING` files and selected build
manifests. It requests at most eight documents, each up to 32 KiB and up to
128 KiB in total. These limits are separate from the source budget.
Every retained document must match the pinned tree's byte length and Git blob
SHA-1 before it is hashed for storage. The completed snapshot and documents
are saved in the same IndexedDB transaction. `restoreBrowserSnapshots`
checks the documentation commit, paths, sizes and SHA-256. Older snapshots
remain readable and can be re-imported at the original commit to add docs.
If an optional document request is rate-limited, interrupted or rejected by
GitHub, the importer stops documentation requests, discards that attempt's
documents and saves the verified source with a retry notice. Cancellation,
invalid tree metadata, a streamed size limit violation or a blob mismatch
still stops the import without publishing a replacement.

`documentationEvidence` in `frontend/src/api/projectDocuments.ts` extracts a
short README quotation when a supported introductory pattern matches. It
recognizes explicitly listed React, Vue, Next.js and Vite dependencies and
simple flit_core, setuptools and Hatchling build-backend declarations.
Folder responsibility text requires a matching folder item in a README
structure section. Missing evidence stays unknown. `ReadingPlan` renders
documents as inert text with separately constructed pinned GitHub links.
For Tomli, `pages-data/tomli-documentation.json` bundles the verified README
and pyproject.toml at the same commit as the prepared source. The Pages
browser suite checks the Git blob identities and SHA-256 of both files.
Learn displays a documentation-unavailable notice if either bundled file
cannot be loaded or verified. The sample source and Analyse remain usable.

### Resume a public learning roadmap

The public learning roadmap is generated by `learningSteps` in
`frontend/src/features/browserRoadmap.tsx`. It uses verified documentation,
saved file recommendations and the same graph query as the folder explorer.
Resume opens the first incomplete step. Visiting a step leaves its checkbox
unchanged.

`browserRoadmapProgress` in `frontend/src/api/browserStorage.ts` stores
checked step IDs in a separate IndexedDB object store. Database version 2
adds the store and preserves existing snapshot records. Imported progress
uses the repository, commit, scope and analyzer key and checks the snapshot
ID. Tomli uses its pinned sample identity. Deleting an import removes its
progress in the same transaction, and clearing the imported library removes
all import progress while retaining Tomli progress. A stale tab cannot
write imported progress after its snapshot is deleted.

**Exercise** — Mark a step in Tomli, refresh the page and follow Resume.
Inspect the separate IndexedDB stores to see which record changed. Reopen a
different repository or commit and compare its checkbox state.

### Read documented setup and contribution instructions

`GettingStarted` in `frontend/src/features/gettingStarted.tsx` receives the
verified documentation already loaded by Learn. `projectGuidance` in
`frontend/src/api/projectGuidance.ts` matches a small allowlist of Markdown
headings in retained README and CONTRIBUTING files. It keeps the original
line numbers and shows up to six setup sections and six contribution
sections. Each excerpt has at most three consecutive plain-text lines.
Different documented instructions get separate entries and citations.
Manifest fields, unsupported headings and unretained docs provide no
setup conclusions.

Code examples stay in the pinned document. The page links to the exact
source range and asks readers to review its effects before copying or
running anything. `DocumentLink` validates the generated GitHub URL
against the repository and commit. The section never fetches embedded
images or follows links from imported markup.

**Exercise** — Open Tomli in public Learn and jump to Getting Started.
Check the installation heading at README line 48 and its example at line
51. Switch to an older saved import without documentation and compare
the unavailable-evidence message.

### Browse folders and trace a saved connection

In public Learn mode, `LearnStructure` in
`frontend/src/features/learnStructureView.tsx` reads `folder` or `file`
from the snapshot URL. `folderView` in `learnStructure.ts` shows one level
at a time, counts only retained descendants and puts the existing reading
recommendations first among sibling files. The first eight folders and eight
files are visible, with remaining siblings in native disclosure controls.
A folder responsibility appears only for an exact observed path explicitly
described in the saved README structure section.

On file selection, `pages.learnGraph` in `frontend/src/api/pages.ts` exposes
the existing graph arrays from the same IndexedDB record or bundled Tomli
snapshot. `fileRelationships` shows up to six cross-file `IMPORTS` matches
and six `CONTAINS` definitions. Incoming matches cite the importing file
and its statement line. Definition links use the saved declaration line.
Source Explorer preserves a return link to the selected Learn file, and
Analyse graph links use the same snapshot and selected graph node. The
explorer uses no extra analyzer or persisted graph.

**Exercise** — Open Learn on Tomli, choose `src/tomli/_parser.py`, and
follow an import to the exact line. Compare the importing file shown in
Learn with the direction of the edge in Analyse. Then select a file with
no cross-file match and explain why the empty state says nothing about
runtime behavior or missing source.

**Exercise** — Add a README under an unsupported nested path to a browser
test fixture. Confirm the importer never requests it. Change the retained
README bytes while leaving its tree identity intact and confirm the import
does not publish an incomplete snapshot.

1. Open **Explore a GitHub repository**. GitHubImportPage in
   frontend/src/features/githubImport.tsx calls importGitHub in
   frontend/src/api/githubImport.ts. Anonymous GitHub GET requests resolve a
   ref, enumerate the pinned tree, verify the license and read selected blobs.
2. analyzeBrowser in frontend/src/api/analyzeBrowser.ts starts the dedicated
   frontend/src/api/browser.worker.ts worker. It shares file, byte and syntax
   budgets across frontend/src/api/pythonAnalysis.ts,
   frontend/src/api/scriptAnalysis.ts, frontend/src/api/javaAnalysis.ts and
   frontend/src/api/cAnalysis.ts.
   Each loads its pinned grammar lazily.
   The JS/TS adapter extracts definitions and matches relative ES specifiers
   against an index of retained paths. It reports ambiguous, external,
   unsupported, unresolved and syntax diagnostics. analyzeJavaFiles indexes
   supported types by their declared packages and matches explicit imports to
   unique, retained top-level declarations. analyzeCFiles in
   frontend/src/api/cAnalysis.ts extracts lexical declarations with C or C++
   WASM and publishes links only for exact retained source-relative quoted
   includes. Namespace nodes use the module kind. Source contents are never executed.
3. saveBrowserSnapshot in frontend/src/api/browserStorage.ts writes a completed
   record to IndexedDB database repobrain-browser, version 1, object store
   snapshots. browserKey in frontend/src/api/browserAnalysis.ts keys it by
   repository, commit, selected scope and analyzer version. browserProfile
   preserves released Python, JS/TS and Java keys and versions C/C++ graphs separately. A failed or
   cancelled transaction leaves existing records intact.
4. pages.manifest, pages.nodes, pages.neighborhood, pages.search and pages.source
   in frontend/src/api/pages.ts reopen the validated data and feed the existing
   workbench. The browser flow has no RepoBrain backend endpoint or PostgreSQL
   write.
5. On the import overview, **Partial repository coverage** shows saved-file
   language counts, the number of files sent through analysis, and graph
   counts. Open **Import size and license** for the input limits applied to
   this snapshot and expand **How connections were found** for diagnostics
   with source links. Available per-kind counts can be lower than the recorded
   total when the worker caps displayed diagnostics.
6. **Understand this repository** suggests a starting file, a connected
   neighborhood where one exists, and a keyword search to try after reading.
   Overview in frontend/src/features/repository.tsx uses BrowserOverview in
   frontend/src/features/browserOverview.tsx only for browser imports.
   browserGuide in frontend/src/features/browserGuide.ts uses filename and
   graph signals from the completed IndexedDB record. It counts distinct
   cross-file import/include neighbors, prefers source over common test,
   example and build-tool files, and
   breaks equal ranks by path. These suggestions are reading clues. This
   code does not establish an entry point, execution order or runtime calls.
7. **Start reading** opens Source Explorer at a saved declaration line
   when available. **See connections** opens Graph Studio on the suggested
   file and its available direction. For sparse graphs it still filters to
   the starting file and explains how to browse other files. **Find code** opens the
   existing keyword search. The guide is recomputed on refresh from the same
   pinned snapshot and has no separate progress data or browser storage key.

Trace a relative import from the pinned source through the worker and Graph
Studio. Then introduce two possible module paths in a fixture and explain
why the analyzer omits that edge. Inspect IndexedDB after cancellation and
explain why the previous snapshot remains available.
