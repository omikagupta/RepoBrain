import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import type { EvidenceSpan } from '../api/contracts'
import { Busy, Empty, ErrorNotice, Heading } from '../ui'

export function Understander({ id }: { id: string }) {
  const query = useQuery({
    queryKey: ['snapshot', id, 'understanding'],
    queryFn: ({ signal }) => api.understanding(id, signal),
  })
  const data = query.data
  const cite = ({ path, line }: EvidenceSpan) => (
    <Link className="commit-link" to={'/snapshots/' + id + '/source?' + new URLSearchParams({ path, line: String(line) })}>
      <code>{path}:{line}</code>
    </Link>
  )
  return <div className="page-stack">
    <Heading eyebrow="Static analysis" title="Project Understander">Explore observable structure and source-backed inferences for this snapshot.</Heading>
    {query.isPending && <Busy>Reading snapshot evidence</Busy>}
    {query.isError && <ErrorNotice error={query.error} />}
    {data && <>
      <Section title="Project purpose">
        <p>Overall purpose is unknown from static analysis. The following module descriptions are quoted from stored source.</p>
        {data.descriptions.length ? <ul>{data.descriptions.map((item) => <li key={item.path}><blockquote>{item.text}</blockquote>{cite(item)}</li>)}</ul>
          : <Empty>No module descriptions were found in the sampled files.</Empty>}
      </Section>
      <Section title="Architecture and structure">
        <p><strong>Verified inventory.</strong> {data.file_count} stored files, {data.node_count} graph nodes, {data.edge_count} directed edges and {data.diagnostics} analysis diagnostics.</p>
        <p>Showing {data.files.length} paths from the stored Python source.</p>
        <details><summary>Browse stored paths</summary><ul>{data.files.map((path) => <li key={path}>{cite({ path, line: 1 })}</li>)}</ul></details>
        <Link to={'/snapshots/' + id + '/graph'}>Explore dependency graph</Link>
      </Section>
      <Section title="Technologies and dependencies">
        <p>Observed Python imports from {data.sampled_files} sampled files. Package installation, versions and runtime availability are unknown.</p>
        {data.imports.length ? <ul>{data.imports.map((item) => <li key={item.text}><strong>{item.text}</strong> · {cite(item)}</li>)}</ul>
          : <Empty>No imports were found in the sample.</Empty>}
      </Section>
      <Section title="Entry points and execution flow">
        <p><strong>Inferred candidates.</strong> Conventional filenames suggest where to start reading. The deployed entry point and runtime execution order are unknown.</p>
        {data.entry_candidates.length ? <ul>{data.entry_candidates.map((item) => <li key={item.path}>{cite(item)}</li>)}</ul> : <Empty>No conventional entry filenames were found.</Empty>}
        <p><strong>Static relationships.</strong> An edge shows a resolved import in the graph. Imports suggest initialization dependencies when executed.</p>
        {data.relationships.length ? <ul>{data.relationships.map((item, index) => <li key={index}>
          <code>{item.source} → {item.target}</code> · {item.relationship} · {cite(item)}
        </li>)}</ul> : <Empty>No resolved import relationships were found.</Empty>}
      </Section>
      <Section title="Classes and functions">
        <p>Sample of stored AST symbols in stable order.</p>
        {data.symbols.length ? <ul>{data.symbols.map((symbol) => <li key={symbol.id}>
          <code>{symbol.qualified_name}</code> · {symbol.is_async ? 'async ' : ''}{symbol.kind} · {cite({ path: symbol.path, line: symbol.start_line ?? 1 })}
        </li>)}</ul> : <Empty>No classes or functions were found.</Empty>}
      </Section>
    </>}
  </div>
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="panel pad stack" aria-label={title}><h2>{title}</h2>{children}</section>
}
