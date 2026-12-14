# Portfolio engineering release review

Reviewed main at `88ae94e35eb25d79e7b3d744acfda7295baa777c` on December 14, 2026.
The public portfolio release is suitable for review as a bounded educational
workbench. The [public full-stack deployment decision](saas-staging-review.md)
remains **NO-GO**. This review changed documentation and portfolio claims.
No public workflow blocker was reproduced in the exercised paths.

## Product evidence

| Task | Outcome |
| --- | --- |
| Start from the [live homepage](https://omikagupta.github.io/RepoBrain/) | The prepared Tomli preview rendered real source, a deduplicated list of import statements and browser keyword results. |
| Open Tomli, locate evidence and explore a dependency | Read the parser in Source Explorer, followed saved imports, ran keyword search and observed the pinned source after Back and refresh. Theme persisted. |
| Import real public source | Imported `sindresorhus/escape-string-regexp` in a fresh Chrome profile. Browser analysis completed and the overview reported retained JavaScript source. |
| Reopen and delete the import | The guided overview reopened after refresh. Deleting the temporary browser record removed it from the library, including after another refresh. |
| Use desktop, tablet and mobile layouts | Live Chrome checks at 1440, 768 and 390 px found no horizontal document overflow. Primary homepage actions and preview controls had a measured minimum height of 38 px. |
| Check accessible presentation | axe-core 4.11.1 reported zero WCAG A/AA violations across 21 scanned live states. The home and overview were checked in both themes. Source, graph, and search were checked in light mode, with reduced motion enabled. |

See [actual screenshots and reproduction steps](milestone-6/README.md).
This walkthrough exercises task completion. Recruiter comprehension, time to
first meaningful action, assistive-technology coverage and accessibility
conformance still need human review.

## Security and reliability

| Boundary | Observed implementation and verification |
| --- | --- |
| Commit and bytes | `frontend/src/api/githubImport.ts` restricts URL form, uses HTTPS GitHub API and raw endpoints, omits credentials and rejects redirects. It resolves a commit before selecting blobs, checks Git object IDs, and saves SHA-256 digests for restore validation. Reviewed the licensed Tomli fixture hash checks and live pinned links. |
| License and budgets | The importer verifies the recognized license blob against the pinned tree. It caps the tree at 10,000 entries and source at 40 fetch attempts, 128 KiB per file, and 2 MiB retained. It skips symlinks, submodules, invalid UTF-8 and Git LFS pointers. This checks repository-level classification. File-specific license terms can still differ. |
| Worker and failure paths | `analyzeBrowser.ts` terminates its worker on cancellation and the 15-second analysis deadline. Language adapters use pinned WASM parser assets and graph budgets. Recoverable grammar errors remain visible as diagnostics. IndexedDB transaction rollback and worker cancellation are exercised by the Pages tests. |
| Persistence | `browserStorage.ts` validates graph shape, path ranges, versions and source digests. A complete record is published transactionally, with a five-snapshot limit. Browser eviction, profile changes and corruption can require re-import. |
| Untrusted source and outbound links | The reviewed rendering path uses React text nodes for code, filenames and parser messages. The application source scan found no `dangerouslySetInnerHTML`, direct `eval` or `new Function` calls. `validation.ts` checks source permalink identity, range and HTTPS GitHub origin. The browser parses code and leaves execution outside the product. Browser engine and parser penetration testing remain outside this review. |
| Dependency checks | `npm audit --omit=dev` reported zero known production findings. The full audit found one low-severity nested `minimatch` advisory confined to the development TypeScript ESLint tree. PyPI per-version metadata reported no active advisories for the 48 exported runtime/vector pins at review time. Windows blocked the optional pip-audit launcher, so the latter is a PyPI metadata check. |
| Pages and CI publishing | `.github/workflows/pages-demo.yml` verifies the Pages build and browser tests before publishing. Pull requests run verification. Only main can upload and deploy. Build jobs use read-only contents permissions, and the deployment job receives Pages and identity permissions. The workflow uses major-tagged Actions and a lockfile. Action tags and the published parser packages remain trusted supply-chain inputs. |

References: [GitHub Pages publishing](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site),
[npm audit](https://docs.npmjs.com/cli/v11/commands/npm-audit), and
[development-toolchain advisory GHSA-3924-r96c-gp9w](https://github.com/advisories/GHSA-3924-r96c-gp9w).

The full-stack application stays local/private. Its tests cover disposable
PostgreSQL, workspace authorization, cancellation and saved conversation
integrity. This milestone does not verify real-provider production access,
origin controls, payment eligibility, or abuse controls.

## Regression and research evidence

- Local frontend lint, type checking, 39 unit tests,
  regular and Pages production builds and 28 Chrome Pages tests passed. Backend
  Ruff lint and format checks and 144 non-PostgreSQL tests passed locally.
- The local Docker Linux engine was unavailable. GitHub CI is the verification
  environment for disposable PostgreSQL, mypy, the non-root runtime and
  real-backend browser coverage. See the checks on the release PR and the
  [last merged full-stack run](https://github.com/omikagupta/RepoBrain/actions/runs/49313035659).
- `python evaluation/audit_run.py` verified frozen hashes, 800 recorded
  attempts and 600 measured runs with zero failures in the stored run.
  Across 24 cross-file questions, the measured graph-enhanced minus hybrid
  mean Evidence Recall@10 difference was +1.39 percentage points
  (95% paired bootstrap interval −6.94 to +9.72), with +25.59 ms median
  cross-file latency. The quality difference is inconclusive. The annotations
  remain machine-assisted and the three repositories have limited architectural
  diversity. The audit verifies saved evidence and did not rerun the experiment.

## Release decision

Review and release the public portfolio documentation with the existing
GitHub Pages app. Browser coverage remains partial, GitHub's anonymous
quotas can interrupt imports, and static matching omits runtime behavior.
The optional local generator can time out or return rejected output.
Independent benchmark annotation and semantic answer reviews remain separate
from engineering regression checks.
