import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, FileCode2, Network, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import { pages } from '../api/pages'
import { Busy, CodeLines, ErrorNotice, Heading } from '../ui'
import { sourceCitation } from './learningPath'

const parserPath = 'src/tomli/_parser.py'

export function useSample() {
  return useQuery({ queryKey: ['shipped-sample'], staleTime: Infinity, queryFn: async ({ signal }) => {
    const [identity] = await pages.manifest(signal)
    const id = identity.snapshot_id
    const [files, summary, nodes] = await Promise.all([
      pages.files(id, signal), pages.summary(id, signal),
      pages.nodes(id, { path: parserPath, name: '', kind: '', cursor: null }, signal),
    ])
    const parser = nodes.items.find(node => node.kind === 'module')
    const declaration = nodes.items.find(node => node.qualified_name.endsWith('.parse_value'))
    if (!parser || !declaration?.start_line) throw new Error('The prepared example is unavailable.')
    const line = declaration.start_line
    const [excerpt, neighborhood] = await Promise.all([
      pages.source(id, parserPath, line, line + 7, signal),
      pages.neighborhood(id, parser.id, 'outgoing', 1, ['IMPORTS'], signal),
    ])
    const imports = new Map<string, { id: string; path: string; line: number }>()
    for (const edge of neighborhood.edges) {
      const target = neighborhood.nodes.find(node => node.id === edge.target_id)
      if (!target || edge.line == null) continue
      const statement = target.path + ':' + edge.line
      imports.set(statement, { id: statement, path: target.path, line: edge.line })
    }
    const dependencies = [...imports.values()]
    return { identity, files, summary, excerpt, dependencies, parser, line, base: '/snapshots/' + id }
  } })
}

export function SamplePreview() {
  const sample = useSample()
  const [view, setView] = useState<'Source' | 'Connections' | 'Search'>('Source')
  const [query, setQuery] = useState('parse_value')
  const [submitted, setSubmitted] = useState('parse_value')
  const id = sample.data?.identity.snapshot_id
  const matches = useQuery({
    queryKey: ['sample-preview-search', id, submitted],
    enabled: !!id && view === 'Search',
    queryFn: ({ signal }) => pages.search(id!, submitted, 3, signal),
  })
  return <section className="sample-preview" aria-label="Interactive Tomli preview">
    <header><FileCode2 size={16} aria-hidden="true" /><strong>hukkin/tomli</strong><span>Live sample</span></header>
    <div className="sample-tabs" role="group" aria-label="Preview views">
      {(['Source', 'Connections', 'Search'] as const).map(item => <button type="button" key={item}
        aria-pressed={view === item} aria-controls="sample-preview-body" onClick={() => setView(item)}>{item}</button>)}
    </div>
    <div className="sample-body" id="sample-preview-body">
      {sample.isPending && <Busy>Loading the prepared example</Busy>}
      {sample.isError && <><ErrorNotice error={sample.error} /><button onClick={() => { void sample.refetch() }}>Retry preview</button></>}
      {sample.data && view === 'Source' && <>
        <p><code>{parserPath}</code></p>
        <CodeLines lines={sample.data.excerpt.lines} />
        <Link to={sourceCitation(sample.data.identity.snapshot_id, { path: parserPath, line: sample.data.line })}>Open these lines <ArrowUpRight size={14} /></Link>
      </>}
      {sample.data && view === 'Connections' && <>
        <p><code>{parserPath}</code> imports these saved files.</p>
        <ul className="sample-results">{sample.data.dependencies.map(item => <li key={item.id}>
          <Link to={sourceCitation(sample.data!.identity.snapshot_id, { path: parserPath, line: item.line })}>
            <code>{item.path}</code><span>Import on line {item.line}</span>
          </Link>
        </li>)}</ul>
        <Link to={sample.data.base + '/graph?' + new URLSearchParams({ node: sample.data.parser.id, direction: 'outgoing' })}>Explore the graph <ArrowUpRight size={14} /></Link>
      </>}
      {sample.data && view === 'Search' && <>
        <form className="sample-search" onSubmit={event => { event.preventDefault(); if (query.trim()) setSubmitted(query.trim()) }}>
          <label htmlFor="sample-query">Search the sample</label>
          <div><input id="sample-query" maxLength={80} value={query} onChange={event => setQuery(event.target.value)} required />
            <button type="submit">Find in Tomli</button></div>
        </form>
        {matches.isPending && <Busy>Searching sample files</Busy>}
        {matches.isError && <ErrorNotice error={matches.error} />}
        {matches.data && <div aria-live="polite">{matches.data.results.length ? <ul className="sample-results">
          {matches.data.results.map(result => <li key={result.chunk_id}><Link to={sourceCitation(sample.data!.identity.snapshot_id, { path: result.path, line: result.start_line })}>
            <code>{result.path}</code><span>Lines {result.start_line}–{result.end_line}</span>
          </Link></li>)}
        </ul> : <p>No matching source. Try <code>parse_value</code>.</p>}</div>}
      </>}
    </div>
  </section>
}

export function SampleOverview({ children }: { children?: ReactNode }) {
  const sample = useSample()
  if (sample.isPending) return <Busy>Opening the Tomli sample</Busy>
  if (sample.isError) return <ErrorNotice error={sample.error} />
  const { identity, base, line, parser, files, summary } = sample.data
  return <div className="page-stack">
    <Heading eyebrow="SAMPLE REPOSITORY" title={identity.repository}>Tomli reads TOML configuration files. Explore a saved version of its Python source.</Heading>
    {children}
    <section className="panel pad stack sample-workbench" aria-labelledby="sample-start">
      <h2 id="sample-start">Start with the parser</h2>
      <p>Read <code>parse_value</code> to see how Tomli recognizes a value. Then follow an import to its declaration in source, or search for a name across the saved files.</p>
      <div className="row">
        <Link className="button primary" to={sourceCitation(identity.snapshot_id, { path: parserPath, line })}><FileCode2 size={16} />Read the parser</Link>
        <Link className="button quiet" to={base + '/graph?' + new URLSearchParams({ node: parser.id, direction: 'outgoing' })}><Network size={16} />Follow parser imports</Link>
        <Link className="button quiet" to={base + '/search?q=parse_value'}><Search size={16} />Search for parse_value</Link>
      </div>
    </section>
    <section className="panel pad stack" aria-labelledby="sample-files">
      <h2 id="sample-files">What’s in the sample</h2>
      <p>{files.length} saved files, {summary.node_count} graph nodes and {summary.edge_count} static relationships at commit <code>{identity.commit_sha.slice(0, 12)}</code>.
        The graph traces source declarations and imports. Runtime calls are outside this view.</p>
      <ul className="list">{files.filter(path => path.startsWith('src/tomli/')).map(path =>
        <li key={path}><Link to={sourceCitation(identity.snapshot_id, { path, line: 1 })}><FileCode2 size={16} /><code>{path}</code></Link></li>)}</ul>
      <Link to={base + '/source'}>Browse all saved files</Link>
    </section>
  </div>
}
