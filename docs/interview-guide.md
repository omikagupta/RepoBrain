# RepoBrain technical interview guide

| Topic | Discussion |
| --- | --- |
| Immutable evidence | Resolve GitHub refs to a full SHA. Store source bytes, hashes and line spans per snapshot. Treat ZIP input as untrusted and workspace-private. Static AST parsing never executes imported code. |
| Retrieval | PostgreSQL lexical matching handles identifier-oriented queries. Exact cosine ranking handles semantic similarity within its cap. Hybrid uses reciprocal rank fusion. Graph-enhanced retrieval adds bounded evidence through stored static edges. Each method remains an independent baseline. |
| Citation validation | Materialize scoped evidence before generation, release the read transaction, and validate returned IDs against the supplied context. Quote and link canonical source on the server. Treat claim support as a separate semantic judgment. |
| Concurrency | Project jobs use leases, deadlines and fencing. Conversation turn writes compare an expected revision atomically. Idempotency protects saves after transport retries. Parallel requests may still begin provider work before one wins the write. |
| Security | Hosted JWT checks and workspace-scoped queries enforce ownership. Application quotas and bounded request processing limit abuse. Private ZIP and hosted generation restrictions reduce data exposure. A public gateway needs independent origin enforcement. |
| Scale and research | The local design favors one service, reproducible snapshots and bounded work. Profile real workloads before changing worker topology, vector search strategy or cache retention. The frozen benchmark is preliminary and graph versus hybrid remains inconclusive. |

Practice explaining what fails when a worker restarts, how citation
validation handles malformed output, and why a hosted gateway must be
tested from the direct origin. Use the [architecture](architecture.md),
[readiness report](production-readiness.md), and
[frozen research report](research-report.md) for concrete evidence.
