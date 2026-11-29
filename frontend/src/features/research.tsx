import { ArrowUpRight } from 'lucide-react'
import { Heading } from '../ui'

const report = 'https://github.com/omikagupta/RepoBrain/blob/1a0e8ffc1d3a02753d9dc68f9c7f4000704f0d2b/docs/research-report.md'
const methods = [
  ['Lexical', '0.00%', '11.28 ms'],
  ['Vector', '62.50%', '49.63 ms'],
  ['Hybrid RRF', '62.50%', '57.37 ms'],
  ['Graph-enhanced', '63.89%', '82.96 ms'],
]

export function ResearchPage() {
  return <div className="page-stack">
    <Heading eyebrow="Benchmark v1" title="Research & evaluation">Frozen retrieval results for 50 questions across three pinned Python repositories.</Heading>
    <section className="panel"><div className="panel-title"><h2>Cross-file retrieval</h2></div>
      <div className="table-scroll"><table className="research-table">
        <thead><tr><th scope="col">Method</th><th scope="col">Evidence Recall@10</th><th scope="col">Median latency</th></tr></thead>
        <tbody>{methods.map(([method, recall, latency]) => <tr key={method}><th scope="row">{method}</th><td>{recall}</td><td>{latency}</td></tr>)}</tbody>
      </table></div>
    </section>
    <section className="panel pad stack"><h2>Interpretation</h2>
      <p>Across 24 cross-file questions, graph expansion improved mean recall by 1.39 percentage points. The paired 95% interval ranged from −6.94 to +9.72 points, so the comparison is inconclusive.</p>
      <p className="muted">Annotations are machine-assisted and awaiting independent review. These measurements describe retrieval, not answer quality.</p>
      <a className="button self-start" href={report} target="_blank" rel="noopener noreferrer">Read the research report <ArrowUpRight size={14} /></a>
    </section>
    <section className="panel pad stack"><h2>Methodology and limits</h2>
      <p>All four retrievers used the same pinned snapshots and CPU ONNX embedding model. The seeded schedule produced 200 warm-ups and 600 measured requests, with no measured failures.</p>
      <p>The first successful measured ranking supplied the quality metrics. Unjudged chunks received zero relevance gain. Two repositories implement TOML, and questions from the same repository are dependent.</p>
      <p>Across all 44 answerable questions, Evidence Recall@10 was 79.55% for hybrid and 78.03% for graph-enhanced retrieval.</p>
    </section>
  </div>
}
