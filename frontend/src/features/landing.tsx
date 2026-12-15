import { ArrowRight, Github, Moon, Sun } from 'lucide-react'
import { Link } from 'react-router-dom'
import { SamplePreview } from './sampleWorkspace'
import { useWorkbenchTheme } from './workbenchTheme'
import './landing.css'

const repo = 'https://github.com/omikagupta/RepoBrain'

export function LandingPage({ wordmark }: { wordmark: React.ReactNode }) {
  const { theme, toggleTheme } = useWorkbenchTheme()
  return <div className="product-site" data-theme={theme}>
    <button className="skip" type="button" onClick={() => document.getElementById('product-main')?.focus()}>Skip to content</button>
    <header className="product-header"><div className="product-wrap">
      <Link to="/" className="brand" aria-label="RepoBrain home">{wordmark}</Link>
      <nav aria-label="Product">
        <Link to="/my-repositories">My repositories</Link>
        <Link to="/help">Help</Link>
        <button type="button" onClick={() => document.getElementById('product-workflow')?.focus()}>How it works</button>
        <Link to="/research">Research</Link>
        <a href={repo} aria-label="View GitHub"><Github size={17} /> GitHub</a>
        <button className="icon-btn" type="button" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'}>
          {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
        </button>
      </nav>
    </div></header>
    <main id="product-main" tabIndex={-1}>
      <section className="product-wrap product-hero" aria-labelledby="product-title">
        <div className="product-intro">
          <h1 id="product-title">Understand unfamiliar codebases, faster.</h1>
          <p>Find where a function is defined, follow its file’s imports, and read the lines behind each match. RepoBrain keeps every result tied to a GitHub commit.</p>
          <div className="product-actions">
            <Link to="/workbench" className="button primary">Explore a sample project <ArrowRight size={16} /></Link>
            <Link to="/import" className="button quiet">Import a GitHub repository</Link>
          </div>
          <small>Start with Tomli, a real Python library. No sign-in or setup.</small>
        </div>
        <SamplePreview />
      </section>
      <section className="product-band"><div className="product-wrap product-section" id="product-workflow" tabIndex={-1}>
        <h2>Find the code behind a connection</h2>
        <ol className="product-steps">
          <li><h3>Find a name</h3><p>Search for a function, class or word in the saved source.</p></li>
          <li><h3>Follow an import</h3><p>See which files the analyzer matched, then open the import line.</p></li>
          <li><h3>Read the evidence</h3><p>Open a numbered excerpt and verify it on GitHub at the saved commit.</p></li>
        </ol>
        <p>Browser imports save a bounded set of public Python, JavaScript, TypeScript, Java, C or C++ files. The graph shows static matches in those files. Build configuration and runtime calls are outside its scope.</p>
        <details><summary>How the browser and local app differ</summary>
          <p>The public workbench uses Tree-sitter, a browser worker and IndexedDB. The local FastAPI and PostgreSQL application also supports semantic retrieval, saved learning and optional AI answers.</p>
        </details>
      </div></section>
      <section className="product-wrap product-section product-research">
        <div><h2>Research and evaluation</h2><Link to="/research">Explore the benchmark <ArrowRight size={15} /></Link></div>
        <p>We tested four retrieval approaches. The preliminary results show added latency from graph expansion and an inconclusive change in recall on cross-file questions. The report includes raw measurements, uncertainty and annotation limitations.</p>
      </section>
    </main>
    <footer className="product-wrap product-footer"><Link to="/" className="brand">{wordmark}</Link>
      <nav aria-label="Footer"><a href={repo}>GitHub</a><a href={repo + '/blob/main/docs/architecture.md'}>Documentation</a><Link to="/research">Research</Link></nav>
    </footer>
  </div>
}
