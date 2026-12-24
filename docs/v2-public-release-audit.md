# V2 public release audit

The live GitHub Pages audit used main at
`f838d28ce8bde06c17ff7a109615f33e9b8137fa`. The draft delivers a
reproducible audit and documentation. The baseline deploy and its frontend
and backend checks passed.
[Pages deployment](https://github.com/omikagupta/RepoBrain/actions/runs/50338026953) ·
[Baseline CI](https://github.com/omikagupta/RepoBrain/actions/runs/50338026885)

| Release surface | Decision | Evidence and gates |
| --- | --- | --- |
| Public GitHub Pages educational demo | **GO for the documented scope** | Live Tomli and real Black journeys passed. Chromium, Firefox and Edge restored progress. No release blocker reproduced. The accessibility and browser coverage gaps below remain open. |
| Public account-enabled full stack | **NO-GO** | Verified operator eligibility and card-free operation, direct-origin protection, edge abuse controls, and restore with Auth identity continuity remain separate blocking gates. See the [staging review](saas-staging-review.md) and [portfolio decision](portfolio-launch.md#final-release-decision). |

## Supported scope

- Pages serves a static browser workbench with bundled Tomli and bounded
  permissively licensed public GitHub imports. Visitors need no account,
  API key, paid provider or RepoBrain server. Pages hosting remains
  ₹0/month. The sample journey made zero requests to other origins.
- Learn presents retained README and manifest evidence, observed folders,
  static connections, suggested reading, Getting Started and manually
  checked roadmap progress. Analyse exposes browser keyword search, source
  lines, static neighborhoods and diagnostics from the same pinned snapshot.
- The importer accepts supported Python, JS/JSX, TS/TSX, Java, C and C++
  extensions. It caps the tree at 10,000 entries, source fetch attempts at
  40, each source file at 128 KiB and retained source at 2 MiB. The separate
  documentation budget is eight files, 32 KiB each and 128 KiB total.
  At most five imported snapshots occupy the browser library.
- Unsupported source, missing or unrecognized licensing, unresolvable
  revisions, truncated trees and anonymous rate limits can prevent import.
  Optional documentation fetch failures retain verified source with a
  warning. Missing or ambiguous links and syntax errors limit the graph.
  Runtime behavior and instructions outside retained documents require
  separate evidence. Documented build and setup commands remain untested.
- PostgreSQL, authentication, ZIP ingestion, server retrieval and optional
  AI generation belong to the local/private stack. The frozen research
  results remain available as historical evidence.

## Browser and accessibility evidence

Fresh isolated profiles opened the live Tomli sample and followed
`src/tomli/_parser.py:13` to the import statement, returned to Learn,
opened Analyse, searched for `parse_value` and opened Getting Started at
README line 51. Tests checked progress with the keyboard, refreshed and
reopened the profile after a browser restart. Chrome repeated the
sample journey at 390 CSS pixels, with no horizontal page overflow.
Chrome additionally performed a real `psf/black` import, saved an
independent step, restarted, deleted the import and verified that the
deleted route was unavailable and Tomli progress survived.

| Browser | Evidence |
| --- | --- |
| Chrome 159.0.8154.59, Windows | Live desktop and mobile-width sample, real Black import, restart and deletion. |
| Playwright Firefox 159.0, Windows | Live desktop sample and restart. |
| Microsoft Edge 159.0.4402.55, Windows | Live desktop sample and restart, using the installed Edge channel. |
| Playwright WebKit, Windows | Execution blocked by missing `nghttp3.dll`. No WebKit or real-device Safari result. |

Chrome ran with reduced motion requested. Keyboard checks exercised
named links, checkboxes and source return navigation. The Pages regression
suite covers visible focus on resumed headings, loading and saved-state
feedback, graph source evidence, mobile navigation, and form errors.
axe-core 4.10.3 returned zero violations for the selected WCAG 2 A/AA and
2.1 A/AA rules on Home, Learn, Source and Graph at both Chrome widths.
That result describes the scanned states. **Manual spoken screen-reader
verification remains outstanding.** The Narrator attempt ended before
any spoken output was observed. Physical mobile devices and
screen-reader/browser combinations are unverified.

[Desktop connections](v2-release-audit/chrome-desktop-connections.png) ·
[Mobile connections](v2-release-audit/chrome-mobile-connections.png) ·
[Desktop Getting Started](v2-release-audit/chrome-desktop-getting-started.png) ·
[Mobile Getting Started](v2-release-audit/chrome-mobile-getting-started.png)

## Measured performance

Single observations from Windows build 26300 on an Intel Core Ultra 5 225U,
using headless Playwright and the live Pages endpoint. The cold run used a
fresh browser context. Warm is the immediate reload in that context.
Learn starts at the sample CTA and ends when the Learn heading is visible.
Graph page ends at its heading. Canvas starts from a selected file and
ends when the graph canvas is visible. Network conditions were uncontrolled.

| Browser and viewport | Home cold | Home warm | Sample Learn | Graph page | Graph canvas |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chrome desktop | 1,217 ms | 172 ms | 1,256 ms | 909 ms | 350 ms |
| Chrome 390 px | 526 ms | 129 ms | 397 ms | 371 ms | 228 ms |
| Firefox desktop | 1,824 ms | 292 ms | 705 ms | 939 ms | 330 ms |
| Edge desktop | 1,714 ms | 162 ms | 1,714 ms | 4,500 ms | 259 ms |

The real Black import took 8,074 ms from submit to the completed snapshot
action, including GitHub requests, worker analysis and persistence. A Chrome
CDP sample reported 55,458,240 bytes of JavaScript heap after the sample
walkthrough. After the Black import, the origin storage estimate reported
344,629 bytes used and a quota of 10,737,762,869 bytes. These are a heap sample
and an origin-wide estimate. Peak process memory, analysis-only timing,
warm re-import timing and performance on physical mobile hardware remain
unmeasured. Edge's single 4.5-second graph route observation warrants tracking,
with no regression conclusion from one network-dependent observation.

## Integrity, privacy and failure handling

- `githubImport.ts` restricts GitHub repository URLs and validates refs before
  reading the public metadata, commit, tree and pinned license. Fetches omit
  credentials, reject redirects and suppress referrers. Each retained file
  must match its pinned Git blob identity and declared size. Repository
  license classification is a screening rule, and file-specific notices
  may still apply.
- `browserStorage.ts` validates snapshot identity, graph references, file
  limits and source/document SHA-256 on restore. The worker is bounded and
  cancellable. IndexedDB transactions protect publication and remove imported
  progress with its snapshot. The suite covers malformed records, interrupted
  writes, upgrade and blocked upgrade, blocked storage, and cancellation.
  Actual disk quota exhaustion and browser eviction were not induced.
- Source and Markdown render as inert text. The guidance view omits code
  previews and source links use validated pinned GitHub destinations. Browser
  fixtures check that embedded scripts and unapproved external and relative
  documentation references trigger no requests. Browser profiles retain local
  data until the user deletes it or the browser clears or evicts it. Direct
  GitHub requests reveal the requested repository to GitHub and are subject
  to its rate limits.
- The Pages workflow uses the npm lockfile, disables checkout credential
  persistence, limits verification permissions to contents read and grants
  Pages write and OIDC only to the gated deploy job. Workflow action tags are
  mutable, and this review does not constitute dependency provenance attestation
  or a penetration test. The npm audit returned zero production advisories
  and one low advisory in the development-only TypeScript lint dependency
  tree. [minimatch advisory](https://github.com/advisories/GHSA-3924-r96c-gp9w)

## Beginner walkthrough

This was a scripted heuristic walkthrough without independent participants.
The sample CTA provides an account-free entry point. The snapshot overview
offers Learn for a reading sequence and Analyse for search, source and
graph. Coverage language explains that saved files are a subset. The
import statement citation supports a static relationship at a particular
commit. Resume opens the next unchecked step, and completion stays a
user action. Getting Started identifies quoted instructions as documentation
and tells learners to check the pinned source before running examples.
No participant comprehension or completion rate was measured.

## Reproduce

Run from `frontend` in PowerShell. Use `chrome,firefox,edge` for the
verified browser matrix and add `webkit` on a host with its dependencies.
The real import uses anonymous GitHub requests. Leave
`REPOBRAIN_AUDIT_REAL` unset to run bundled sample journeys only. Set
`REPOBRAIN_AUDIT_AXE` to an absolute path to axe-core 4.10.3's
`axe.min.js` for the scoped accessibility scan.

```powershell
npm ci
npx playwright install firefox webkit
$env:REPOBRAIN_AUDIT_BROWSERS = 'chrome,firefox,edge'
$env:REPOBRAIN_AUDIT_REAL = '1'
$env:REPOBRAIN_AUDIT_SCREENSHOTS = '../docs/v2-release-audit'
node scripts/audit-pages.mjs
npm run lint
npm run typecheck
npm test
npm run build
npm run build:pages
npx playwright test --config playwright.pages.config.ts
```

The scripted walkthrough prints observed timings, storage, versions and
scan findings. The Pages suite uses deterministic GitHub response fixtures
for unsupported source, unavailable evidence, integrity failures, rate
limits, storage faults, mixed-language analysis and graph coverage. Timings
above are from the live walkthrough. Resume claims should use the public
features verified here and the separate evidence in
[resume bullets](resume-bullets.md) for local infrastructure and benchmark work.

## Live deployment recheck

GitHub’s Pages deployment metadata identified main commit
`cfcdbc25d8b85d7cebfd9449b881dded648f541e`, the approved PR #51 merge.
The verify and deploy jobs passed, as did frontend and backend CI for
the same SHA. [Pages workflow](https://github.com/omikagupta/RepoBrain/actions/runs/50504083761) ·
[Frontend and backend workflow](https://github.com/omikagupta/RepoBrain/actions/runs/50504083759)

The same audit script passed on the deployed URL in fresh unauthenticated
Chrome 159.0.8154.113 profiles. Desktop and 390 px mobile-width checks
covered Tomli, Learn and Analyse, keyword search, exact import evidence,
the graph canvas, Getting Started, and progress after refresh. The
desktop real Black import also verified browser restart, deletion and
preservation of Tomli's separate progress. The bundled sample journey
made zero cross-origin requests. The eight scoped axe scans reported
zero violations.

| Chrome viewport | Home cold | Home warm | Sample Learn | Graph page | Graph canvas |
| --- | ---: | ---: | ---: | ---: | ---: |
| Desktop | 5,130 ms | 89 ms | 1,036 ms | 910 ms | 243 ms |
| 390 px | 1,054 ms | 186 ms | 532 ms | 907 ms | 125 ms |

The real Black import completed in 26,038 ms. Chrome reported a
53,620,564-byte JavaScript heap sample after the sample walkthrough and
an origin storage usage estimate of 351,317 bytes after the import.
These are single observations under uncontrolled network conditions.
The 30-second fetch deadline remains a practical limit on slower
connections. The baseline table above retains its original observations.

The production npm audit continued to report zero advisories. The full
audit reported a high-severity parse5 advisory through jsdom, used here
for local and CI unit tests, and the existing low-severity minimatch
advisory in the lint dependency tree. npm's proposed jsdom fix is a
major test-tool upgrade. Keep that maintenance separate from Pages
deployment verification.
[parse5 advisory](https://github.com/advisories/GHSA-wp8c-jm64-5g84) ·
[minimatch advisory](https://github.com/advisories/GHSA-3924-r96c-gp9w)

The recheck supports **GO** for the Pages educational demo at ₹0/month
and **NO-GO** for public full-stack SaaS. GitHub Pages continues to meet
the static hosting requirements. The outstanding manual accessibility,
WebKit, physical-device Safari and storage exhaustion checks still apply.
