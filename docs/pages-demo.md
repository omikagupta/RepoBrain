# RepoBrain public interactive demo

The GitHub Pages build is a static educational edition of the same React
workspace. The default route opens the product landing page. Select
**Launch Workbench** to open the demo, or use the workbench sidebar to return.
Bookmarkable workbench links use hash routes under `/RepoBrain/`.
The workbench loads one approved snapshot of `hukkin/tomli` at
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
It has no ingestion, sign-in, database connection, vector search, hybrid
search, graph-enhanced search, or answer generation. The regular FastAPI,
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
