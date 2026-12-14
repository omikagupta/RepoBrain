# Public workbench release evidence

## Screenshots

| View | Before | Redesigned |
| --- | --- | --- |
| Homepage | [Desktop](before-home.png) | [Desktop](after-home-1440.png) · [Mobile](after-home-390.png) |
| Sample overview | [Desktop](before-workbench.png) | [Desktop dark](after-workbench-1440.png) · [Mobile dark](after-workbench-390.png) |
| Evidence views | | [Source](after-source.png) · [Graph](after-graph.png) · [Keyword search](after-search.png) |

The baseline captures the existing public site. The redesigned screenshots
capture the Pages production build from a loopback preview using the shipped
Tomli snapshot.

## Local Chrome measurements

One fresh context per viewport, reduced motion enabled, no network throttling,
and the production Pages build served on loopback. Ready time ran from
navigation through a visible source excerpt. Largest Contentful Paint was
read from a browser performance observer. Transfer sizes include browser
resource entries through the first idle period.

| Viewport width | Source preview ready | LCP | Transferred resource bytes |
| ---: | ---: | ---: | ---: |
| 1440 px | 537 ms | 448 ms | 251,533 |
| 768 px | 447 ms | 340 ms | 251,115 |
| 390 px | 429 ms | 320 ms | 251,115 |

axe-core 4.11.1 reported zero WCAG A/AA violations in the 21 scanned states.
At each width the scan covered the homepage and sample overview in both
themes and the source, graph and search pages in light mode. The measured
pages had no horizontal document overflow. The Chrome regression suite
checks keyboard activation, the shared theme preference and a refreshed
source link. The graph has a textual route to its nodes and relationships.

These are local synthetic checks. They do not establish public network
performance, accessibility conformance or what a first-time human visitor
can complete in 30–60 seconds.

## Reproduce the journey

1. From frontend, run npm ci and npm run build:pages.
2. Serve the build with npx vite preview --base /RepoBrain/ --host 127.0.0.1.
3. Open the homepage in a fresh browser profile. Try the source,
   connections and search tabs in the live preview.
4. Open the sample, read the parser, follow a saved import, and submit the
   suggested keyword query. Open one source result and refresh.
5. Run npx playwright test -c playwright.pages.config.ts for the fixture suite.
