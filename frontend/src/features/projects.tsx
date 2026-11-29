import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api, type ProjectRecord } from '../api/client'
import { validRepository } from '../api/validation'
import { Busy, Empty, ErrorNotice, Heading } from '../ui'
import { hosted } from './auth'
import { useDemo } from './demo'

const stages: Record<ProjectRecord['state'], string> = {
  queued: 'Queued', ingesting: 'Collecting pinned source', analyzing: 'Analyzing source and building graph',
  indexing: 'Building lexical index', completed: 'Ready', failed: 'Preparation failed', cancelled: 'Cancelled',
}
const active = (row: ProjectRecord) => ['queued', 'ingesting', 'analyzing', 'indexing'].includes(row.state)

export function ProjectsPage() {
  const demo = useDemo()
  const cache = useQueryClient()
  const [repo, setRepo] = useState('')
  const [ref, setRef] = useState('')
  const [filter, setFilter] = useState('')
  const [filterInput, setFilterInput] = useState('')
  const [validation, setValidation] = useState('')
  const projects = useQuery({
    queryKey: ['projects', filter], queryFn: ({ signal }) => api.projects(filter, signal),
    enabled: !demo.readOnly,
    refetchInterval: (query) => query.state.data?.some(active) ? 2000 : false,
  })
  const action = useMutation({
    mutationFn: async (work: () => Promise<unknown>) => work(),
    onSuccess: () => cache.invalidateQueries({ queryKey: ['projects'] }),
  })

  if (demo.loading) return <Busy>Checking workspace mode</Busy>
  if (demo.readOnly) return <Empty>Project management is unavailable in this read-only mode.</Empty>
  return <div className="page-stack">
    <Heading eyebrow="Workspace" title="Projects">Prepare a public Python repository and reopen it at its pinned commit.</Heading>
    {hosted && <Link to="/">Manage your workspace</Link>}
    <form className="panel pad stack" onSubmit={(event) => {
      event.preventDefault()
      if (action.isPending) return
      const input = repo.trim()
      if (!validRepository(input.replace(/^https:\/\/github\.com\//, '').replace(/\/$/, ''))) {
        setValidation('Enter a public GitHub repository URL or owner/name.')
        return
      }
      setValidation('')
      action.mutate(async () => {
        await api.createProject(input, ref.trim())
        setFilter('')
        setFilterInput('')
        setRepo('')
        setRef('')
      })
    }}>
      <h2>Import repository</h2>
      <label className="field">GitHub repository<input value={repo} maxLength={180} required onChange={(event) => setRepo(event.target.value)} placeholder="https://github.com/owner/repository" /></label>
      <label className="field">Branch, tag or commit (optional)<input value={ref} maxLength={200} onChange={(event) => setRef(event.target.value)} /></label>
      {validation && <p role="alert">{validation}</p>}
      <button className="primary self-start" disabled={action.isPending}>Create project</button>
    </form>
    <form className="form-row" onSubmit={(event) => { event.preventDefault(); setFilter(filterInput.trim()) }}>
      <label className="field">Find projects<input value={filterInput} maxLength={140} onChange={(event) => setFilterInput(event.target.value)} /></label>
      <button>Search projects</button>
    </form>
    {action.isError && <ErrorNotice error={action.error} />}
    {projects.isPending && <Busy>Loading projects</Busy>}
    {projects.isError && <ErrorNotice error={projects.error} />}
    {projects.data?.length === 0 && <Empty>{filter ? 'No projects matched your search.' : 'Import a repository to create your first project.'}</Empty>}
    {projects.data?.map((row) => <article key={row.id} className="panel pad stack">
      <h2>{row.name}</h2>
      <p>{row.repository}{row.commit_sha && <> · <code>{row.commit_sha}</code></>}</p>
      <p aria-live="polite">{stages[row.state]}{row.error && ' · ' + row.error}</p>
      <div className="row">
        {row.state === 'completed' && row.snapshot_id && <Link className="button" to={'/snapshots/' + row.snapshot_id + '/overview'}>Open workbench</Link>}
        <button disabled={action.isPending} onClick={() => {
          const name = window.prompt('Project name', row.name)?.trim()
          if (name && name.length <= 140) action.mutate(() => api.renameProject(row.id, name))
        }}>Rename</button>
        {active(row) && <button disabled={action.isPending} onClick={() => action.mutate(() => api.projectJob(row.id, 'cancel'))}>Cancel preparation</button>}
        {['failed', 'cancelled'].includes(row.state) && <button disabled={action.isPending} onClick={() => action.mutate(() => api.projectJob(row.id, 'retry'))}>Retry preparation</button>}
        {!active(row) && <button disabled={action.isPending} onClick={() => {
          if (window.confirm('Delete this project? Shared repository snapshots are retained.')) action.mutate(() => api.deleteProject(row.id))
        }}>Delete project</button>}
      </div>
    </article>)}
  </div>
}
