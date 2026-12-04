# RepoBrain three-minute portfolio demonstration

Before recording, start the [local workspace](../README.md#run-the-repobrain-workspace)
and prepare a small public GitHub snapshot such as Tomli. Keep an existing
prepared snapshot open so preparation time does not interrupt the recording.
If showing a fixture-generated answer, label it **Deterministic test fixture**.
The [browser smoke workflow](../README.md#run-the-repobrain-workspace) uses a
disposable backend and PostgreSQL with mocked GitHub and generation providers.

| Time | On screen and narration |
| --- | --- |
| 0:00–0:30 | Open the dashboard and show the GitHub import form. Switch to the prepared project. “RepoBrain pins a repository to an immutable commit, then prepares searchable source and a static dependency graph.” |
| 0:30–1:00 | Open Project Understander, follow an entry-point citation, then complete and resume a Learning Studio lesson. “Observed source facts and inferred reading order are labeled separately.” |
| 1:00–1:35 | Find a symbol in Code Search, open Graph Studio, and follow a directed import to line-numbered source. Show the commit SHA and explain that graph expansion is bounded. |
| 1:35–2:15 | Open a saved cited conversation and inspect its source. Refresh and reopen it from the conversation library. If using the disposable fixture, demonstrate a fresh question and label the output. “Validation confirms the citation points to retrieved evidence. I still read the source to verify the claim.” |
| 2:15–2:45 | Open Research and Evaluation. On 24 cross-file questions, graph-enhanced recall at 10 was 1.39 points higher than hybrid RRF, with an interval crossing zero and 25.59 ms added median latency. State that labels await independent human review. |
| 2:45–3:00 | End on the [public educational demo](https://omikagupta.github.io/RepoBrain/). “You can search, explore the Tomli graph, and inspect pinned source in your browser. Imports, learning progress, and AI conversations run locally.” |
