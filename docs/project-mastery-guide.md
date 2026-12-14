# RepoBrain project mastery guide

Start with the public Tomli demo to learn the reading workflow. Use the
[local workspace](../README.md#run-the-repobrain-workspace) to study writes,
authorization, and background work. Paths below are relative to the repository
root. Route and storage descriptions are based on the implementation.

## Navigation map

For a new import, start at Projects. Snapshot tools is the manual route
for opening an existing UUID, checking an ingestion, or importing source
without the project preparation workflow. Code Search starts with keyword
matching. The mode selector lets you choose an advanced ranking when its
required indexes and model are available.

| URL | Component in frontend/src | Purpose and controls |
| --- | --- | --- |
| / (Pages) | features/landing.tsx · LandingPage | Launch Workbench opens the pinned demo. Workflow selects a product illustration. GitHub opens the repository. |
| /workbench (Pages) | app.tsx · Home | Opens the approved snapshot. Back to landing page returns to the product site. |
| / (local or hosted) | features/workspaceDashboard.tsx · WorkspaceDashboard | Start an import, reopen a project or recent snapshot, resume learning, or reopen a conversation. Hosted mode adds WorkspacePage from features/workspace.tsx for workspace provisioning, logout and removal. |
| /projects | features/projects.tsx · ProjectsPage | Search saved projects, submit a GitHub URL and ref, upload an enabled private ZIP, open completed work, rename, cancel, retry, or delete. |
| /repositories and /snapshots/:id/repository | features/repository.tsx · RepositoryPage | Snapshot tools. Reopen by UUID or from recent history, or submit manual ingestion. In read-only mode it lists approved snapshots. |
| /snapshots/:id and /snapshots/:id/overview | app.tsx · SnapshotRoute and features/repository.tsx · Overview | Confirm repository, pinned revision and graph/index readiness. Refresh reads existing markers. |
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
