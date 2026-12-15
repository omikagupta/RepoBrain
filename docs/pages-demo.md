# RepoBrain public interactive demo

The GitHub Pages build is a static educational edition of the same React
workspace. The default route opens the product landing page. Select
**Launch Workbench** to open the demo, or use the workbench sidebar to return.
Bookmarkable workbench links use hash routes under `/RepoBrain/`.
The instant demo loads an approved snapshot of `hukkin/tomli` at
`43a86ade8b795c6ef9b4ec53372a607cd1ed426f`. The workspace reads a bundled
export of 14 Python files, 94 graph nodes and 101 directed edges. Each source
file was taken from the pinned public GitHub archive and checked against its
SHA-256 in the prepared snapshot. The [MIT license](../frontend/pages-data/TOMLI-LICENSE.txt)
ships with the demo.

Search runs in the browser. It matches case-insensitive ASCII identifier
tokens in non-overlapping 12-line windows, requires every distinct query
token in a window, and ranks by occurrence count, path, and starting line.
These scores are specific to the demo. The Research & Evaluation page shows
the separate frozen benchmark of the original retrieval methods.

The demo includes graph neighborhoods, pinned source links, and line windows.
It also supports bounded browser imports. Sign-in, database connections, vector,
hybrid and graph-enhanced search, and answer generation stay in the full stack. The regular FastAPI,
PostgreSQL, hosted-auth, and local AI profiles retain their existing builds.

## Verify locally

From PowerShell with Node.js 24 and the Playwright Chromium browser installed:

```powershell
Set-Location frontend
npm ci
npm run build:pages
npx playwright test --config playwright.pages.config.ts
```

The Playwright check serves the production bundle under `/RepoBrain/` on
loopback and exercises hash routing, refresh, search, source evidence,
graph navigation, mobile layout, and theme changes. The export test checks
source hashes and graph endpoints. The Pages workflow uploads only the
Vite output after a successful build and browser tests on `main`.

## Publish after approval

1. Review and merge the pull request only after explicit approval. Confirm
   the repository is public and GitHub Actions and Pages are permitted.
2. In **Settings → Pages → Build and deployment**, select **GitHub Actions**
   as the source. Leave the custom domain empty. Under **Settings →
   Environments → github-pages**, restrict deployment to `main` when that
   setting is available.
3. Require reviewed pull requests on `main` in the repository ruleset.
   Merging triggers the Pages build, browser tests and deployment.
   Pull requests run verification only. For a manual retry, select
   **Actions → Public educational demo → Run workflow** and choose `main`.
4. Open the deployment URL shown by the workflow in a signed-out browser.
   Confirm the label, search for `parse_value`, open the cited source,
   reload the source route, and explore the graph. Confirm that the browser
   uses the static assets and makes no backend API requests.

The expected project URL is
[`omikagupta.github.io/RepoBrain/`](https://omikagupta.github.io/RepoBrain/).
Verify the actual URL from the deployment job after publication. Public
GitHub Pages uses the existing GitHub repository and requires no separate
hosting account, database, domain purchase, or paid API.


## Import a public repository

Choose **Explore a GitHub repository**, paste its GitHub repository URL, and
optionally enter a branch, tag, or commit. The importer resolves it to a commit,
reads the Git tree, and inspects the license for that version. It reads eligible
source from GitHub's raw file host and checks each file against the pinned Git
blob hash before retaining it. Search and Source Explorer use the same
browser-side workbench as Tomli. The import overview reports coverage,
exclusions, and the pinned license notice.

The beta accepts MIT, BSD-2-Clause, BSD-3-Clause, Apache-2.0, and 0BSD
classification. It selects regular UTF-8 .py, .js, .jsx, .ts, .tsx, .java, .c,
.h, .cc, .cpp, .cxx, .hpp and .hh files in path order and
allows up to 10,000 tree entries, 40 source fetch attempts, 128 KiB per file,
2 MiB retained source, and 30 seconds per import. Symlinks, submodules,
unsupported files, and oversized entries are skipped. A truncated tree,
failed verification, timeout, or cancelled request leaves any previously saved
snapshot available. The browser library keeps up to five completed imports
alongside the built-in Tomli example. Use **Re-import** to load a saved commit
into the form, **Delete** to remove one snapshot, and **Clear browser storage**
to remove all imports. Browser quota or eviction can require re-importing.

Anonymous GitHub quotas can be shared by users on the same network. Use the
retry time shown when available or open Tomli. RepoBrain sends read-only
requests directly to GitHub without credentials and treats downloaded content
as text. It does not fetch submodules or run repository code. Repository-level
license classification does not certify the terms of every individual file.
Avoid redistributing imported source without checking the relevant notices.

If GitHub cannot find a license for the selected commit, the importer stops
even when the repository is public. Use a ref with a recognized supported
license. The importer reports an unresolvable ref and a commit without
supported source files separately.

Imported projects support keyword search, source browsing, and static
dependency graphs. The dedicated worker uses pinned web-tree-sitter 0.25.10
with Python 0.25.0, JavaScript 0.25.0, TypeScript/TSX 0.23.2, Java 0.23.5, C
0.24.1 and C++ 0.23.4
grammar WASM, with a 15-second deadline
and caps on syntax visits, nodes, edges and displayed diagnostics. It infers
no runtime calls or symbol-import edges. Relative imports use the selected
package context, and an optional leading src directory is treated as a source
root. Dotted names require a unique regular package at each parent level.
Namespace packages and runtime path changes are outside this analysis.
Duplicate module paths and package attributes that cannot be distinguished
from submodules are ambiguous. Missing or external modules and
unsupported relationships are reported without guessed edges. Syntax-error
files stay readable and are omitted from definition and import analysis.

For JavaScript and TypeScript, the graph models static relative ES import
statements and supported definitions. An explicit extension must match the
stored file. An extensionless path considers direct .js, .jsx, .ts and .tsx
files and directory index files. Multiple candidates are ambiguous. Bare
package names and aliases are reported as external. Dynamic imports,
CommonJS require, type-only statements, re-exports and compiler configuration
are outside the supported resolver. Missing files stay unresolved. JS and TS
source excerpts use plain text with original line numbers.

Java files appear as module nodes labelled with their declared package and
filename. Classes, interfaces, enums and records share the class node kind.
Constructors and declared methods share the method kind. Java import edges
match an explicit qualified name to a unique top-level class, interface, enum
or record in the saved files. Paths and build directory names do not determine
package identity. Static, wildcard, nested-type and annotation-type imports
are diagnosed. Missing and duplicate declarations cannot create import edges.
The analyzer omits implicit same-package references, method calls, inheritance,
local and anonymous classes, and build or module resolution. Java excerpts are
plain numbered source.

Java-containing analysis has its own IndexedDB scope and version. Released
Python-only and Python/JS/TS records continue to reopen.

C and C++ extract source-level function declarations and definitions, named
structs and classes, namespaces, and syntactically declared members. Namespace
nodes use the module kind. The method kind describes declarations within a
class or struct. A qualified out-of-line function retains its written name and
uses the function kind. A .h file tries the C++ grammar first and uses C when
the C++ parse has errors. This policy does not infer the actual compiler dialect.

Quoted includes produce edges only for exact paths relative to the including
file, inside the repository, whose targets were retained. Multiple same-suffix
headers elsewhere produce an ambiguity diagnostic. A sole alternate location
still stays unresolved. Angle-bracket, macro-based and conditional quoted
includes have separate diagnostics. Build flags, include paths, macro expansion,
conditional branch selection, linker dependencies and runtime calls are outside
this analysis. Declaration nodes label syntax even when that code is inside a
conditional branch. Template citations start at the template declaration.
Files the grammar cannot parse stay readable without declaration or include
edges from their contents. This can affect valid C++ that relies on compiler
features or preprocessing. For example, the pinned cxxopts header uses
angle-bracket header tests inside `__has_include` and declaration macros.
C/C++ snapshots use a new IndexedDB scope and
analyzer version. Previously released Java, JS/TS and Python keys stay compatible.

The local stack retains its account and project features, uploads, learning
progress, semantic search and optional generation.
