import { ArrowRight, FileCode2, FlaskConical, Github, Network, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import searchScreenshot from '../../pages-data/workbench-search.png'
import graphScreenshot from '../../pages-data/workbench-graph.png'
import './landing.css'

const repo = 'https://github.com/omikagupta/RepoBrain'

const features = [
  [Search, 'Code intelligence', 'Search Python identifiers and inspect the matching source in place.'],
  [Network, 'Dependency exploration', 'Follow directed import and containment relationships through an interactive graph.'],
  [FileCode2, 'Commit-pinned source', 'Open exact line ranges and trace the evidence back to an immutable GitHub commit.'],
  [FlaskConical, 'Research evaluation', 'Compare four retrieval methods using published measurements and reproducible artifacts.'],
] as const

export function LandingPage({ wordmark }: { wordmark: React.ReactNode }) {
  return <div className="product-site">
    <header className="product-header"><div className="product-wrap">
      <Link to="/" className="brand" aria-label="RepoBrain home">{wordmark}</Link>
      <nav aria-label="Product"><Link to="/research">Research</Link><a href={repo}>GitHub</a><Link to="/workbench">Workbench <ArrowRight size={14} /></Link></nav>
    </div></header>
    <main>
      <section className="product-wrap product-hero">
        <p className="product-label">Open-source code intelligence</p>
        <h1>Understand code.<br />Beyond the file.</h1>
        <p>RepoBrain connects Python source, dependency graphs, and retrieval evidence so you can explore how a repository fits together.</p>
        <div className="product-actions">
          <Link to="/workbench" className="button primary">Launch Workbench <ArrowRight size={16} /></Link>
          <a className="button quiet" href={repo}><Github size={16} /> View GitHub</a>
        </div>
        <small>The public interactive demo runs in your browser on a pinned Tomli snapshot.</small>
        <figure><img src={searchScreenshot} alt="RepoBrain workbench showing ranked code search results and highlighted Tomli source" fetchPriority="high" /><figcaption>Code search in the full RepoBrain workbench</figcaption></figure>
      </section>
      <section className="product-band"><div className="product-wrap">
        <p className="product-label">The workbench</p>
        <h2>From a search result to the surrounding code</h2>
        <div className="product-features">{features.map(([Icon, name, description]) =>
          <div key={name}><Icon size={20} aria-hidden="true" /><h3>{name}</h3><p>{description}</p></div>)}</div>
        <figure><img src={graphScreenshot} alt="RepoBrain dependency graph showing a Tomli module and its directed relationships" loading="lazy" /><figcaption>Exploring a module neighborhood in the dependency graph</figcaption></figure>
      </div></section>
      <section className="product-wrap product-section">
        <p className="product-label">How it works</p><h2>One commit from ingestion to evidence</h2>
        <ol className="product-steps">
          <li><h3>Pin a snapshot</h3><p>The full application ingests public Python source at an immutable Git commit.</p></li>
          <li><h3>Index the structure</h3><p>Python AST analysis builds the dependency graph. PostgreSQL stores source, lexical indexes and vectors.</p></li>
          <li><h3>Explore the evidence</h3><p>The React and Cytoscape.js workbench displays ranked excerpts, graph neighborhoods and pinned source links.</p></li>
        </ol>
        <p className="product-stack">React · TypeScript · Cytoscape.js · FastAPI · PostgreSQL · pgvector</p>
        <p>The Pages demo uses the same workbench with browser-side lexical search and exported source and graph data. Ingestion, vector-based retrieval and AI answers require the full application.</p>
      </section>
      <section className="product-band"><div className="product-wrap product-research">
        <div><p className="product-label">Research and evaluation</p><h2>What graph expansion changed</h2></div>
        <div><p>Across 24 cross-file questions, graph-enhanced retrieval exceeded hybrid RRF by 1.39 percentage points in mean Evidence Recall@10. The 95% paired bootstrap interval was −6.94 to +9.72 points. Median latency increased by 25.59 ms.</p>
        <p>The result is inconclusive. Annotations are machine-assisted, and the three repositories represent limited architectural diversity.</p>
        <Link to="/research" className="button quiet">Explore benchmark results <ArrowRight size={16} /></Link></div>
      </div></section>
    </main>
    <footer className="product-wrap product-footer"><Link to="/" className="brand">{wordmark}</Link>
      <nav aria-label="Footer"><a href={repo}>GitHub</a><a href={repo + '/blob/main/docs/architecture.md'}>Documentation</a><a href={repo + '/blob/main/docs/research-report.md'}>Research report</a></nav>
    </footer>
  </div>
}
