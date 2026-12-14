import { ArrowRight, FileCode2, FlaskConical, Github, Network, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useState } from 'react'
import searchScreenshot from '../../pages-data/workbench-search.png'
import graphScreenshot from '../../pages-data/workbench-graph.png'
import './landing.css'

const repo = 'https://github.com/omikagupta/RepoBrain'

const features = [
  [Search, 'Code intelligence', 'Search code identifiers and inspect the matching source in place.'],
  [Network, 'Dependency exploration', 'Follow directed import and containment relationships through an interactive graph.'],
  [FileCode2, 'Commit-pinned source', 'Open exact line ranges and trace the evidence back to an immutable GitHub commit.'],
  [FlaskConical, 'Research evaluation', 'Compare four retrieval methods using published measurements and reproducible artifacts.'],
] as const

const workflow = [
  { label: 'Search', title: 'Start with a symbol', text: 'Look up parse_value in the prepared Tomli snapshot and inspect matching source windows.', image: searchScreenshot, alt: 'Ranked Tomli search results beside the source excerpt' },
  { label: 'Trace', title: 'Follow the dependencies', text: 'Expand a function or module to follow stored import and containment edges in either direction.', image: graphScreenshot, alt: 'Directed dependency neighborhood for the Tomli parser' },
  { label: 'Verify', title: 'Open the pinned source', text: 'Follow a result to exact lines at commit 43a86ade. The source explorer preserves line numbers and links to the original GitHub file.', image: searchScreenshot, alt: 'Tomli source excerpt with pinned commit and line numbers' },
] as const

export function LandingPage({ wordmark }: { wordmark: React.ReactNode }) {
  const [step, setStep] = useState(0)
  const current = workflow[step]
  const jump = (id: string) => document.getElementById(id)?.focus()
  return <div className="product-site">
    <header className="product-header"><div className="product-wrap">
      <Link to="/" className="brand" aria-label="RepoBrain home">{wordmark}</Link>
      <nav aria-label="Product"><button type="button" onClick={() => jump('product-workflow')}>Workflow</button><button type="button" onClick={() => jump('product-architecture')}>Architecture</button><Link to="/research">Research</Link><Link to="/workbench">Workbench <ArrowRight size={14} /></Link></nav>
    </div></header>
    <main>
      <section className="product-wrap product-hero">
        <div className="product-intro">
        <p className="product-label">Open-source code intelligence</p>
        <h1>Understand code.<br />Beyond the file.</h1>
        <p>RepoBrain connects source files, dependency graphs, and retrieval evidence so you can explore how a repository fits together.</p>
        <div className="product-actions">
          <Link to="/import" className="button primary">Explore a GitHub repository <ArrowRight size={16} /></Link>
          <Link to="/workbench" className="button quiet">Launch Workbench</Link>
          <a className="button quiet" href={repo}><Github size={16} /> View GitHub</a>
        </div>
        <small>Import a small public Python, JavaScript, TypeScript or Java repository or open Tomli instantly.</small>
        </div>
        <figure><img src={searchScreenshot} alt="RepoBrain workbench showing ranked code search results and highlighted Tomli source" fetchPriority="high" /><figcaption>Code search in the full RepoBrain workbench</figcaption></figure>
      </section>
      <section className="product-band"><div className="product-wrap" id="product-workflow" tabIndex={-1}>
        <p className="product-label">The workbench</p>
        <h2>Follow a result through the repository</h2>
        <p>A text match can tell you where a name appears. To understand what the code does, you often need to follow it across files. RepoBrain keeps the match, its dependency neighborhood, and the pinned source together.</p>
        <div className="product-workflow">
          <div className="product-workflow-controls" role="group" aria-label="Walkthrough steps">
            {workflow.map(({ label }, index) => <button key={label} type="button" aria-pressed={step === index} aria-controls="product-workflow-preview" onClick={() => setStep(index)}><code>0{index + 1}</code> {label}</button>)}
          </div>
          <div className="product-preview" id="product-workflow-preview">
            <div><h3>{current.title}</h3><p>{current.text}</p><Link className="button quiet" to="/workbench">Try it in the workbench <ArrowRight size={15} /></Link></div>
            <img src={current.image} alt={current.alt} loading="lazy" />
          </div>
        </div>
        <div className="product-features">{features.map(([Icon, name, description]) =>
          <div key={name}><Icon size={20} aria-hidden="true" /><h3>{name}</h3><p>{description}</p></div>)}</div>
      </div></section>
      <section className="product-wrap product-section" id="product-architecture" tabIndex={-1}>
        <p className="product-label">How it works</p><h2>One commit from ingestion to evidence</h2>
        <ol className="product-steps">
          <li><h3>Pin a snapshot</h3><p>The full application ingests public Python source at an immutable Git commit.</p></li>
          <li><h3>Index the structure</h3><p>Python AST analysis builds the dependency graph. PostgreSQL stores source, lexical indexes and vectors.</p></li>
          <li><h3>Explore the evidence</h3><p>The React and Cytoscape.js workbench displays ranked excerpts, graph neighborhoods and pinned source links.</p></li>
        </ol>
        <p className="product-stack">React · TypeScript · Cytoscape.js · FastAPI · PostgreSQL · pgvector</p>
        <p>The Pages demo uses the same workbench with browser-side lexical search and exported source and graph data. Browser imports support keyword search, source browsing and static Python, JavaScript, TypeScript and Java dependency graphs. Project preparation, vector-based retrieval and AI answers require the full application.</p>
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
