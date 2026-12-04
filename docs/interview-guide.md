# RepoBrain technical interview guide

Use the [architecture](architecture.md), [readiness report](production-readiness.md),
and [research report](research-report.md) to support these answers.

## Ingestion and persistence

1. **What problem does RepoBrain solve?** It helps developers navigate unfamiliar Python repositories using searchable source, static dependency graphs, and explanations tied to a specific snapshot.
2. **Why resolve a Git ref to a commit before ingestion?** Branches and tags can move. Resolving once lets the stored source, graph, index, and citations refer to the same immutable revision.
3. **Why store source content in PostgreSQL?** Source windows and citations can be reproduced from the stored snapshot without re-fetching GitHub. The trade-off is storage growth, so ingestion and retention are bounded.
4. **How does public GitHub ingestion limit network exposure?** The backend validates repository identifiers and refs and pins requests to approved GitHub endpoints. Response sizes and execution time are bounded.
5. **How does ZIP import differ from GitHub import?** A ZIP snapshot is workspace-private and identified by its upload digest. Its source stays out of public exports and generation.
6. **How do you handle hostile ZIPs?** Validate member paths and normalized names, reject unsafe members and collisions, and bound entries and decompressed bytes while reading. Imported code is treated as data.
7. **What survives a worker restart?** PostgreSQL retains project state and job records. A worker can reclaim expired work, subject to the lease and retry rules.
8. **How does stale-worker fencing help?** A worker must still own the lease when publishing results. An expired worker cannot overwrite the state published by its replacement.

## Static analysis and retrieval

9. **Which relationships does Graph Studio show?** It shows stored containment, module imports, and resolved symbol imports. Dynamic dispatch and runtime calls are outside the graph's guarantees.
10. **How do you handle invalid Python files?** Keep the stored source inspectable, record analysis diagnostics, and omit unsupported AST findings for that file.
11. **Why bound graph traversal?** Cycles and high-degree nodes can multiply work. Depth and result caps bound the query and rendering cost, and truncation communicates when the view is partial.
12. **What goes into a graph export?** The visible bounded view. JSON carries snapshot identity, nodes, edges, and truncation metadata. Visual exports represent the displayed graph.
13. **What does lexical search do well?** PostgreSQL full-text search handles identifiers and other indexed terms. It depends on token overlap and can miss conceptually related code described with different words.
14. **How does vector retrieval work?** A pinned embedding model encodes source chunks and queries. The bounded exact search uses cosine similarity and keeps the embedding model and index version compatible.
15. **Why use reciprocal rank fusion?** Lexical and cosine scores have different scales. Fusion combines ranked positions and uses deterministic tie-breaking.
16. **What does graph-enhanced retrieval add?** It maps leading hybrid chunks to source symbols and searches bounded static neighborhoods for further indexed chunks. The result includes provenance for the expansion.
17. **What happens when a retrieval prerequisite is absent?** The UI reports the missing index or provider for the selected mode. The user can choose an available mode explicitly.

## Generation, authorization, and concurrency

18. **How does the backend validate citations?** It resolves returned IDs only against the request's materialized evidence and returns canonical source metadata. Unknown IDs or invalid output fail validation.
19. **What does that validation establish?** It establishes structural grounding, such as whether a citation identifies evidence supplied to the model. A reviewer still checks whether that evidence supports the wording of the claim.
20. **How is prompt injection handled?** Repository text enters the prompt as untrusted evidence. The provider has no execution tools, and output and citations are validated before use.
21. **How does a failed answer affect saved conversations?** Failed validation occurs before the turn write. A rejected regeneration leaves the previous answer and revision intact.
22. **How do retries avoid duplicate conversation turns?** Requests carry an idempotency identifier and an expected revision. A transactional write checks the revision, and a replay can return the saved result.
23. **Can two concurrent requests both call the model?** They may begin provider work before the write is decided. Revision checks protect stored history, while provider admission limits restrain concurrent generation.
24. **How is workspace isolation enforced?** The backend validates hosted JWTs and applies workspace and snapshot ownership checks to protected resources. Tests exercise cross-workspace denial.
25. **Why do quotas and CORS serve different purposes?** Persistent quotas constrain usage across concurrent requests. CORS controls browser cross-origin access, while origin authorization and rate limiting must also apply to direct clients.

## Research and operations

26. **How was retrieval evaluated?** Four production retrieval methods ran against 50 questions from three pinned repositories. The frozen benchmark records 600 successful measured executions, separate from warm-up attempts.
27. **What did the cross-file experiment show?** Graph-enhanced Evidence Recall@10 was 1.39 percentage points above hybrid RRF. The 95% paired interval crossed zero, and median latency increased by 25.59 ms. The result is inconclusive.
28. **What limits the research conclusions?** The labels are machine-assisted, repository diversity is limited, and retrieval evidence metrics do not establish answer correctness.
29. **Why is the hosted stack still a no-go?** Operator eligibility and end-to-end card-free operation have not passed. Live origin authorization, edge abuse controls, and recovery with preserved Auth identities also remain unverified.
30. **What can a reviewer try today?** The Pages demo offers Tomli search, graph exploration, source browsing, and research. Docker Compose provides the local full stack, with deterministic learning and optional loopback generation.
