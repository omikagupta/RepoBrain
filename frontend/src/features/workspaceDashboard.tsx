import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import { Busy, Empty, ErrorNotice, Heading } from '../ui'
import { hosted } from './auth'
import { savedSnapshots } from './repository'

export function WorkspaceDashboard() {
  const projects = useQuery({ queryKey: ['projects', ''], queryFn: ({ signal }) => api.projects('', signal) })
  const conversations = useQuery({
    queryKey: ['session-library', 'dashboard'],
    queryFn: ({ signal }) => api.sessionLibrary(new URLSearchParams(), signal),
  })
  const recent = savedSnapshots().slice(0, 4)
  const latest = recent[0]
  const readiness = useQuery({
    queryKey: ['snapshot', latest?.snapshot_id, 'readiness'], enabled: !!latest,
    queryFn: ({ signal }) => api.readiness(latest!.snapshot_id, signal),
  })
  const summary = useQuery({
    queryKey: ['snapshot', latest?.snapshot_id, 'summary'], enabled: !!latest && readiness.data?.graph_analyzed === true,
    queryFn: ({ signal }) => api.summary(latest!.snapshot_id, signal),
  })
  return <div className="page-stack">
    <Heading eyebrow="Workspace" title="Project dashboard">Import a Python repository, then explore its source at a pinned revision.</Heading>
    <div className="row">
      <Link className="button primary" to="/projects">Import repository</Link>
      <Link className="button quiet" to="/repositories">Open repository workspace</Link>
      <Link className="button quiet" to="/conversations">Conversation library</Link>
    </div>
    <div className="columns">
      <section className="panel pad stack" aria-label="Projects and snapshots">
        <h2>Projects and snapshots</h2>
        {projects.isPending && <Busy>Loading projects</Busy>}
        {projects.isError && <ErrorNotice error={projects.error} />}
        {recent.length > 0 && <><h3>Recently opened</h3><ul className="stack">{recent.map((item) => <li key={item.snapshot_id}>
          <Link to={`/snapshots/${item.snapshot_id}/overview`}>{item.repository}</Link> · <code>{item.commit_sha.slice(0, 12)}</code>
        </li>)}</ul></>}
        {latest && readiness.data && <p>{latest.repository} · Graph {readiness.data.graph_analyzed ? 'ready' : 'unprepared'} · Lexical index {readiness.data.lexical_version ? 'ready' : 'unprepared'}</p>}
        {summary.data && <p>{summary.data.analyzed_files} analyzed files · {summary.data.node_count} graph nodes · {summary.data.edge_count} relationships</p>}
        {latest && readiness.data?.graph_analyzed && <Link className="self-start" to={`/snapshots/${latest.snapshot_id}/learning`}>Resume learning</Link>}
        {projects.data?.length ? <><h3>Saved projects</h3><ul className="stack">{projects.data.slice(0, 5).map((project) => <li key={project.id}>
          {project.state === 'completed' && project.snapshot_id
            ? <><Link to={`/snapshots/${project.snapshot_id}/overview`}>{project.name}</Link>{' · '}<Link aria-label={'Resume learning in ' + project.name} to={`/snapshots/${project.snapshot_id}/learning`}>Resume learning</Link></>
            : <Link to="/projects">{project.name}</Link>}
          {' · '}{project.state}
        </li>)}</ul></> : projects.isSuccess && !recent.length && <Empty>Import your first repository to prepare a snapshot.</Empty>}
      </section>
      <section className="panel pad stack" aria-label="Recently updated conversations">
        <h2>Recently updated conversations</h2>
        {conversations.isPending && <Busy>Loading conversations</Busy>}
        {conversations.isError && <ErrorNotice error={conversations.error} />}
        {conversations.data?.items.length ? <ul className="stack">{conversations.data.items.slice(0, 5).map((chat) => <li key={chat.id}>
          <Link to={`/snapshots/${chat.snapshot_id}/answers?session=${chat.id}`}>{chat.title}</Link>
          <p className="muted">{chat.repository} · {chat.message_count} messages</p>
        </li>)}</ul> : conversations.isSuccess && <Empty>Saved conversations appear here after you create one.</Empty>}
      </section>
    </div>
    <section className="panel pad stack" aria-label="Getting started">
      <h2>From repository to evidence</h2>
      <ol className="stack">
        <li>Import a public GitHub repository and wait for its snapshot and indexes.</li>
        <li>Open Project Understander or Learning and follow the source citations.</li>
        <li>Explore static dependencies in Graph Studio and inspect the pinned source.</li>
        <li>{hosted ? 'Use Code Search to find source evidence. AI generation is disabled in hosted mode.' : 'Ask a cited question once a public snapshot is prepared and a generation provider is configured.'}</li>
      </ol>
      <p className="muted">Analysis covers supported UTF-8 Python source within indexing limits. Private uploads cannot use generation. Read-only demos expose prepared snapshots and omit write controls.</p>
    </section>
  </div>
}
