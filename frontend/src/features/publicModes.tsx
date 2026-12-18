import { ArrowRight, BookOpen, FileCode2, Network, Search } from 'lucide-react'
import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { importedSnapshot } from '../api/pages'
import type { Snapshot } from '../api/contracts'
import { documentationEvidence, documentationWarnings, documentHashMatches, orderedDocuments, validProjectDocuments, type ProjectDocuments } from '../api/projectDocuments'
import { useQuery } from '@tanstack/react-query'
import { pinnedLink } from '../api/validation'
import { Busy, Empty, ErrorNotice, Heading } from '../ui'
import { browserGuide } from './browserGuide'
import { sourceCitation } from './learningPath'
import { useSample } from './sampleWorkspace'
import { learnFileUrl } from './learnStructure'
import { LearnStructure } from './learnStructureView'
import { BrowserRoadmap } from './browserRoadmap'

export function PublicModeNavigation({ id }: { id: string }) {
  const { pathname, search } = useLocation()
  const base = '/snapshots/' + id
  const page = pathname.split('/').at(-1)
  const params = new URLSearchParams(search)
  const fromLearn = params.get('mode') === 'learn'
  const diagnostics = page === 'overview' && params.get('details') === 'diagnostics'
  const active = page === 'learn' || (page === 'source' && fromLearn) ? 'learn'
    : diagnostics || ['analyse', 'graph', 'search', 'source'].includes(page ?? '') ? 'analyse' : null
  return <nav className="mode-switch" aria-label="Repository modes">
    <Link to={base + '/learn'} aria-current={active === 'learn' ? 'true' : undefined}><BookOpen size={16} />Learn</Link>
    <Link to={base + '/analyse'} aria-current={active === 'analyse' ? 'true' : undefined}><Network size={16} />Analyse</Link>
  </nav>
}

export function ModeChoices({ id }: { id: string }) {
  const base = '/snapshots/' + id
  return <section className="mode-choices" aria-label="Choose a repository mode">
    <div className="panel pad stack">
      <h2>Learn</h2><p>Start with guided reading and see what the saved files can tell you.</p>
      <Link className="button primary self-start" to={base + '/learn'}><BookOpen size={16} />Learn this repository</Link>
    </div>
    <div className="panel pad stack">
      <h2>Analyse</h2><p>Inspect source, trace static connections, or search for a name in the saved code.</p>
      <Link className="button quiet self-start" to={base + '/analyse'}><Network size={16} />Analyse this repository</Link>
    </div>
  </section>
}

function learnSource(id: string, path: string, line = 1) {
  return sourceCitation(id, { path, line }) + '&mode=learn'
}

interface ReadingFile { path: string; line: number; reason: string }

function DocumentLink({ snapshot, path, line }: { snapshot: Snapshot; path: string; line?: number }) {
  const url = 'https://github.com/' + snapshot.repository + '/blob/' + snapshot.commit_sha + '/' +
    path.split('/').map(encodeURIComponent).join('/') + (line ? '#L' + line : '')
  const href = pinnedLink(snapshot, path, line ?? null, line ?? null, url)
  return href ? <a href={href} target="_blank" rel="noopener noreferrer"><code>{path}{line ? ':' + line : ''}</code></a> : <code>{path}</code>
}

function ReadingPlan({ snapshot, files, coverage, reading, documentation, sampleDocumentationFailed, importKey }: {
  snapshot: Snapshot; files: string[]; coverage: string; reading: ReadingFile[]; documentation?: ProjectDocuments
  sampleDocumentationFailed?: boolean
  importKey?: string
}) {
  const id = snapshot.snapshot_id
  const { hash, key: navigationKey } = useLocation()
  useEffect(() => {
    if (['#learn-project', '#learn-structure-title', '#learn-evidence-limits'].includes(hash))
      document.getElementById(hash.slice(1))?.focus()
  }, [hash, navigationKey])
  const evidence = documentationEvidence(documentation, files)
  const warning = documentation?.unavailable
  const reimport = '/import?' + new URLSearchParams({
    repository: 'https://github.com/' + snapshot.repository, ref: snapshot.commit_sha,
  })
  return <div className="page-stack">
    <Heading eyebrow="Learn mode" title={'Learn ' + snapshot.repository}>Get oriented in the saved source and decide what to read next.</Heading>
    <BrowserRoadmap key={id} identity={{ snapshotId: id, repository: snapshot.repository, commit: snapshot.commit_sha, importKey }}
      documented={!!evidence.purpose} files={files} reading={reading} />
    <section className="panel pad stack">
      <h2 id="learn-project" tabIndex={-1}>Project overview</h2>
      {sampleDocumentationFailed ? <p className="notice" role="status">The prepared Tomli documentation could not be loaded or verified. You can still read the saved source.</p>
        : warning ? <p className="notice" role="status">{documentationWarnings[warning]} Verified source was saved. <Link to={reimport}>Re-import this pinned commit</Link> to retry documentation later.</p>
        : evidence.purpose ? <div className="stack">
        <p><strong>From the README</strong></p>
        <blockquote>{evidence.purpose.text}</blockquote>
        <DocumentLink snapshot={snapshot} path={evidence.purpose.path} line={evidence.purpose.line} />
      </div> : <p>Not established from available documentation.{evidence.readme && <> Read the pinned <DocumentLink snapshot={snapshot} path={evidence.readme} />.</>}</p>}
      <p>{files.length} saved source {files.length === 1 ? 'file' : 'files'} · <code>{snapshot.commit_sha.slice(0, 12)}</code></p>
      <p>This is a retained subset of the repository. Setup steps and runtime behavior require separate evidence.</p>
      {!documentation && !sampleDocumentationFailed && <p>Documentation was not included in this saved snapshot. <Link to={reimport}>Import this repository again</Link> to look for documentation at this commit.</p>}
      {orderedDocuments(documentation).map(([path, file]) => <details key={path}>
        <summary>Read {path}</summary>
        <p><DocumentLink snapshot={snapshot} path={path} /></p>
        <pre className="project-document-text">{file.text}</pre>
      </details>)}
    </section>
    <section className="panel pad stack">
      <h2 id="learn-evidence-limits" tabIndex={-1}>What the evidence can establish</h2>
      <p>The saved snapshot shows retained paths, declarations and supported static connections at this commit. A README description records what the author documents.</p>
      <p>Missing files, runtime behavior and undocumented design decisions require more evidence. A checked step records your progress through the roadmap.</p>
    </section>
    <section className="panel pad stack">
      <h2>Technologies</h2>
      <p><strong>Languages in retained source</strong> {coverage}</p>
      {evidence.technologies.length ? <ul className="browser-guide-files">
        {evidence.technologies.map(item => <li key={item.path + ':' + item.declaration}>
          <strong>{item.name}</strong> · <code>{item.declaration}</code> · <DocumentLink snapshot={snapshot} path={item.path} line={item.line} />
        </li>)}
      </ul> : <p>{warning || sampleDocumentationFailed ? 'Manifest evidence is unavailable.'
        : 'No supported framework or build-tool declarations were identified in the saved manifests.'}</p>}
      <p>Manifest declarations show what the project lists. Runtime use requires separate evidence.</p>
    </section>
    <LearnStructure id={id} files={files} recommended={reading.map(file => file.path)}
      descriptions={evidence.descriptions} documentLink={item => <DocumentLink snapshot={snapshot} path={item.path} line={item.line} />} />
    <section className="panel pad stack">
      <h2>Suggested reading order</h2>
      {reading.length ? <ol className="browser-guide-steps">
        {reading.map(file => <li key={file.path}><Link to={learnSource(id, file.path, file.line)}><code>{file.path}:{file.line}</code></Link>
          <p>{file.reason}</p><Link to={learnFileUrl(id, file.path)}>Explore connections for <code>{file.path}</code></Link></li>)}
      </ol> : <p>The saved files contain no suggested starting excerpt. Use the file list to open any saved source.</p>}
      <p>Pick a name or import in an excerpt, then use Analyse to look for related evidence.</p>
      <Link className="button quiet self-start" to={'/snapshots/' + id + '/analyse'}>Open Analyse mode <ArrowRight size={15} /></Link>
    </section>
  </div>
}

function SampleLearning({ snapshot }: { snapshot: Snapshot }) {
  const sample = useSample()
  const documentation = useQuery({ queryKey: ['shipped-documentation', snapshot.commit_sha], staleTime: Infinity, retry: false, queryFn: async () => {
    const { default: data } = await import('../../pages-data/tomli-documentation.json')
    if (!validProjectDocuments(data, snapshot.commit_sha) ||
      !Object.hasOwn(data.files, 'README.md') || !Object.hasOwn(data.files, 'pyproject.toml') ||
      !(await Promise.all(Object.values(data.files).map(documentHashMatches))).every(Boolean)) {
      throw new Error('The sample documentation could not be verified.')
    }
    return data
  } })
  if (sample.isPending || documentation.isPending) return <Busy>Loading the sample reading plan</Busy>
  if (sample.isError) return <ErrorNotice error={sample.error} />
  return <ReadingPlan snapshot={snapshot} files={sample.data.files} documentation={documentation.data}
    sampleDocumentationFailed={documentation.isError} coverage="Python" reading={[{
    path: sample.data.parser.path, line: sample.data.line, reason: 'This excerpt shows the saved parse_value declaration.',
  }]} />
}

export function PublicLearn({ snapshot, shippedSample }: { snapshot: Snapshot; shippedSample: boolean }) {
  if (shippedSample) return <SampleLearning snapshot={snapshot} />
  const imported = importedSnapshot(snapshot.snapshot_id)
  if (!imported) return <Empty>This snapshot is no longer available. Reopen it from My repositories or import it again.</Empty>
  const guide = browserGuide(imported)
  return <ReadingPlan snapshot={snapshot} files={Object.keys(imported.files).sort()} importKey={imported.key}
    documentation={imported.documentation}
    coverage={guide.languages.map(([language, count]) => language + ' (' + count + ')').join(', ')}
    reading={guide.suggestions.map(file => ({
      ...file, reason: file.reason + (file.outgoing ? ' It points to ' + file.outgoing + ' other saved ' + (file.outgoing === 1 ? 'file.' : 'files.') :
        file.incoming ? ' Other saved files point to it.' : ''),
    }))} />
}

export function PublicAnalyse({ snapshot }: { snapshot: Snapshot }) {
  const base = '/snapshots/' + snapshot.snapshot_id
  const imported = importedSnapshot(snapshot.snapshot_id)
  return <div className="page-stack">
    <Heading eyebrow="Analyse mode" title={'Analyse ' + snapshot.repository}>Inspect evidence from the same pinned snapshot used in Learn.</Heading>
    <section className="panel pad stack" aria-label="Analysis tools">
      <div className="list shortcuts">
        <Link to={base + '/source'}><FileCode2 size={18} /><span><strong>Source Explorer</strong><br />Read saved files and open their pinned GitHub lines.</span></Link>
        <Link to={base + '/graph'}><Network size={18} /><span><strong>Dependency graph</strong><br />Follow static imports or includes between retained files.</span></Link>
        <Link to={base + '/search'}><Search size={18} /><span><strong>Code search</strong><br />Find a name or word in the saved source.</span></Link>
      </div>
    </section>
    <section className="panel pad stack">
      <h2>Analysis limits</h2>
      <p>Search and dependencies cover saved files. The graph shows static matches, and runtime behavior needs separate evidence.</p>
      {imported && <Link to={base + '/overview?details=diagnostics'}>Review import diagnostics and coverage ({imported.analysis.summary.diagnostic_count})</Link>}
    </section>
  </div>
}

export function PublicHelp() {
  return <div className="page-stack">
    <Heading eyebrow="Browser workspace" title="Help">Choose a public GitHub project or start with the prepared Tomli sample.</Heading>
    <section className="panel pad stack">
      <h2>Open a repository</h2>
      <p>Paste the repository’s GitHub URL. Leave the ref blank for its default branch. Imports can stop if GitHub limits requests, the license is unsupported, or the files exceed browser limits.</p>
      <div className="row"><Link className="button primary" to="/import">Import a GitHub repository</Link><Link to="/workbench">Open Tomli</Link></div>
      <h2>Read and explore</h2>
      <p>Learn suggests a reading order. Analyse lets you inspect the same files and static connections. Toggle modes at the top of the repository workspace.</p>
      <h2>Find your saved work</h2>
      <p>Imports are stored in this browser. Clearing site data or using a different browser can make a saved snapshot unavailable.</p>
      <Link to="/my-repositories">Open My repositories</Link>
    </section>
  </div>
}
