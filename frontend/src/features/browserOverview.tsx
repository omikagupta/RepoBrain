import { Link, useSearchParams } from 'react-router-dom'
import type { ReactNode } from 'react'
import type { AnalysisDiagnostic, BrowserSnapshot } from '../api/browserAnalysis'
import { documentationWarnings } from '../api/projectDocuments'
import { browserGuide } from './browserGuide'
import { sourceCitation } from './learningPath'

const diagnosticLabels = {
  syntax: 'Parser issues', ambiguous: 'Ambiguous matches', unsupported: 'Unsupported forms',
  unresolved: 'Unresolved matches', external: 'External references',
}
const previewLimit = 12

function DiagnosticList({ id, diagnostics }: { id: string; diagnostics: AnalysisDiagnostic[] }) {
  return <ul className="browser-guide-files">{diagnostics.map((item, index) => <li key={index}>
    <Link to={sourceCitation(id, { path: item.path, line: item.line })}><code>{item.path}:{item.line}</code></Link>
    {' · '}{item.kind} · {item.detail}
  </li>)}</ul>
}

export function BrowserOverview({ snapshot, children }: { snapshot: BrowserSnapshot; children?: ReactNode }) {
  const [params] = useSearchParams()
  const { snapshot: identity, analysis, bytes, entries, skipped, license } = snapshot
  const id = identity.snapshot_id
  const base = '/snapshots/' + id
  const { suggestions, languages, diagnostics, shownDiagnostics, diagnosticTotal, syntaxFiles } = browserGuide(snapshot)
  const first = suggestions[0]
  const firstSource = first ? sourceCitation(id, first) : base + '/source'
  const graphNode = first?.connection ?? first?.fileNode
  const direction = first?.incoming && first.outgoing ? 'both' : first?.incoming ? 'incoming' : 'outgoing'
  const graphLink = first ? base + '/graph?' + new URLSearchParams({
    file: first.path, ...(graphNode ? { node: graphNode } : {}),
    ...(first.connection ? { direction } : {}),
  }) : base + '/graph'
  const files = Object.keys(snapshot.files).length
  const licenseLink = 'https://github.com/' + identity.repository + '/blob/' + identity.commit_sha + '/' +
    license.path.split('/').map(encodeURIComponent).join('/')
  return <>
    <section className="panel pad stack" aria-labelledby="browser-coverage">
      <h2 id="browser-coverage">Partial repository coverage</h2>
      <p>This snapshot contains {files} retained source {files === 1 ? 'file' : 'files'} from the pinned commit.
        Search and graph exploration are limited to saved files.</p>
      {snapshot.documentation?.unavailable && <p className="notice" role="status">
        {documentationWarnings[snapshot.documentation.unavailable]} Verified source was saved. Open Learn for retry instructions.
      </p>}
      <dl className="readiness">
        <div><dt>Detected languages</dt><dd>{languages.map(([name, count]) => name + ' (' + count + ')').join(', ')}</dd></div>
        <div><dt>Files sent through analysis</dt><dd>{analysis.summary.analyzed_files}</dd></div>
        <div><dt>Graph nodes</dt><dd>{analysis.summary.node_count}</dd></div>
        <div><dt>Directed relationships</dt><dd>{analysis.summary.edge_count}</dd></div>
      </dl>
      {syntaxFiles > 0 && <p>{syntaxFiles} {syntaxFiles === 1 ? 'file has' : 'files have'} a parser issue in the displayed diagnostics.
        Their source is still available to read.</p>}
      <p><a href={'https://github.com/' + identity.repository + '/commit/' + identity.commit_sha} target="_blank" rel="noopener noreferrer">
        Commit <code>{identity.commit_sha.slice(0, 12)}</code></a> · {license.id} · <a href={licenseLink} target="_blank" rel="noopener noreferrer">Pinned license file</a></p>
      <details>
        <summary>Import size and license</summary>
        <p>{bytes.toLocaleString()} source bytes retained. The Git tree contained {entries.toLocaleString()} entries including directories.</p>
        {Object.keys(skipped).length > 0 && <ul>{Object.entries(skipped).map(([reason, count]) =>
          <li key={reason}>{reason} · {count}</li>)}</ul>}
        <details><summary>Read license notice</summary><pre className="wrap">{license.text}</pre></details>
      </details>
    </section>
    {children}
    <section className="panel pad stack" aria-labelledby="browser-guide">
      <h2 id="browser-guide">Understand this repository</h2>
      <p>Use the retained source to see what these files declare and how the analyzer matched connections between them.</p>
      <ol className="browser-guide-steps">
        <li><strong>Read a starting file</strong>
          <p>{first ? <>Open <code>{first.path}</code> and look for a name or declaration you want to follow.</> :
            'Open Source Explorer and choose a saved file.'}</p>
          {first && <p>{first.reason}</p>}
          <Link className="button primary" to={firstSource}>Start reading</Link>
        </li>
        <li><strong>Follow a connection</strong>
          <p>{first?.connection ? <>
            {direction === 'incoming' ? 'Follow imports or includes from other saved files into ' :
              direction === 'outgoing' ? 'Follow imports or includes from ' : 'Follow imports or includes into and out of '}
            <code>{first.path}</code>. Open a relationship’s source line to see the statement.
          </> : first ? <>The snapshot has no matched cross-file links for <code>{first.path}</code>. Open its graph to inspect saved nodes or clear the filter to browse other files.</> :
            'Choose a saved file in the graph to explore any available declarations and connections.'}</p>
          <Link className="button quiet" to={graphLink}>See connections</Link>
        </li>
        <li><strong>Find another reference</strong>
          <p>Search for a name from the file you just read and open a matching excerpt.</p>
          <Link className="button quiet" to={base + '/search'}>Find code</Link>
        </li>
      </ol>
      {suggestions.length > 0 && <details>
        <summary>Why these starting files?</summary>
        <p>Suggestions use filename conventions and distinct saved-file links as reading clues. Execution order requires separate evidence.</p>
        <ul className="browser-guide-files">{suggestions.map(file => <li key={file.path}>
          <Link to={sourceCitation(id, file)}><code>{file.path}:{file.line}</code></Link>
          <p>{file.reason} {file.outgoing > 0 && <>It points to {file.outgoing} other saved {file.outgoing === 1 ? 'file' : 'files'}. </>}
            {file.incoming > 0 && <>{file.incoming} other saved {file.incoming === 1 ? 'file points' : 'files point'} to it.</>}</p>
        </li>)}</ul>
      </details>}
      <details open={params.get('details') === 'diagnostics' || undefined}>
        <summary>How connections were found</summary>
        <p>The graph shows declarations and supported static imports or includes matched within saved files. Runtime calls and build configuration are outside this view.</p>
        <p>{diagnosticTotal} diagnostics. Showing up to {shownDiagnostics}.</p>
        {diagnostics.length > 0 && <ul>{diagnostics.map(([kind, count]) =>
          <li key={kind}>{diagnosticLabels[kind]} · {count} available</li>)}</ul>}
        {shownDiagnostics > 0 && <DiagnosticList id={id} diagnostics={analysis.diagnostics.slice(0, previewLimit)} />}
        {shownDiagnostics > previewLimit && <details>
          <summary>See {shownDiagnostics - previewLimit} more diagnostic source lines</summary>
          <DiagnosticList id={id} diagnostics={analysis.diagnostics.slice(previewLimit)} />
        </details>}
      </details>
    </section>
  </>
}
