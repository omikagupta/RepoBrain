import { useMutation, useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import type { EvidenceSpan } from '../api/contracts'
import { Busy, Empty, ErrorNotice, Heading } from '../ui'
import { hosted } from './auth'

export function Understander({ id, canGenerate }: { id: string; canGenerate: boolean }) {
  const query = useQuery({
    queryKey: ['snapshot', id, 'understanding'],
    queryFn: ({ signal }) => api.understanding(id, signal),
  })
  const data = query.data
  const explanation = useMutation({ mutationFn: () => api.explainProject(id) })
  const cite = ({ path, line }: EvidenceSpan, endLine = line) => (
    <Link className="commit-link" to={'/snapshots/' + id + '/source?' + new URLSearchParams({ path, line: String(line) })}>
      <code>{path}:{line}{endLine > line ? '–' + endLine : ''}</code>
    </Link>
  )
  return <div className="page-stack">
    <Heading eyebrow="Static analysis" title="Project Understander">Explore observable structure and source-backed inferences for this snapshot.</Heading>
    <Link className="button self-start" to={`/snapshots/${id}/learning?lesson=architecture`}>Study the architecture lesson</Link>
    {query.isPending && <Busy>Reading snapshot evidence</Busy>}
    {query.isError && <ErrorNotice error={query.error} />}
    {data && <>
      <Section title="AI-generated explanation">
        {hosted || data.source_digest
          ? <p>AI explanation is unavailable for hosted or private ZIP snapshots.</p>
          : !canGenerate ? <p>AI generation is unavailable. Static analysis is available below.</p>
          : <><p>Generation sends selected public source excerpts to the configured provider. Check the linked source before relying on an explanation.</p>
            <button type="button" className="primary self-start" disabled={explanation.isPending}
              onClick={() => { if (!explanation.isPending) explanation.mutate() }}>{explanation.isError ? 'Retry AI Explanation' : 'Generate AI Explanation'}</button></>}
        {explanation.isPending && <Busy>Generating cited explanation</Busy>}
        {explanation.isError && <ErrorNotice error={explanation.error} />}
        {explanation.data && <div className="stack" aria-live="polite">
          <p>Citation references are validated against source. Review the source to assess each claim.</p>
          {explanation.data.status === 'insufficient_evidence' && <Empty>Insufficient evidence for an AI explanation.</Empty>}
          <ol>{explanation.data.claims.map((claim, index) => <li key={index}>
            <strong>{claim.kind === 'observation' ? 'Observation' : 'Inference'}</strong> · {claim.text}
            <ul>{claim.citations.map((citationId) => {
              const citation = explanation.data.citations.find((entry) => entry.citation_id === citationId)
              return citation && <li key={citationId}>{cite({ path: citation.path, line: citation.start_line }, citation.end_line)}</li>
            })}</ul>
          </li>)}</ol>
          {explanation.data.limitations.length > 0 && <><h3>Unknowns and limitations</h3>
            <ul>{explanation.data.limitations.map((item, index) => <li key={index}>{item}</li>)}</ul></>}
        </div>}
      </Section>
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
