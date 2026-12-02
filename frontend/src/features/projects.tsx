import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, uploadProject, type ProjectRecord } from '../api/client'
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
  const [file, setFile] = useState<File>()
  const [name, setName] = useState('')
  const [sent, setSent] = useState(0)
  const controller = useRef<AbortController | null>(null)
  const policy = useQuery({
    queryKey: ['zip-policy'], queryFn: ({ signal }) => api.uploadPolicy(signal),
    enabled: !demo.readOnly && !hosted,
  })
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
    {policy.data?.enabled && <form className="panel pad stack" onSubmit={(event) => {
      event.preventDefault()
      if (!file || action.isPending || controller.current || !name.trim()) return
      const maxBytes = policy.data?.max_bytes ?? 0
      const operation = new AbortController()
      controller.current = operation
      setSent(0)
      action.mutate(async () => {
        try {
          if (!file.name.toLowerCase().endsWith('.zip') || file.size > maxBytes) {
            throw new Error('Choose a ZIP file within the displayed upload limit.')
          }
          await uploadProject(file, name.trim(), operation.signal, setSent)
          setFile(undefined)
          setName('')
          setFilter('')
          setFilterInput('')
        } finally {
          controller.current = null
          void cache.invalidateQueries({ queryKey: ['projects'] })
        }
      })
    }}>
      <h2>Upload a private ZIP</h2>
      <p>UTF-8 Python source only. Upload limit {policy.data.max_bytes.toLocaleString()} bytes. Uploaded code is analyzed locally and AI answers are disabled.</p>
      <label className="field">Project name<input required value={name} maxLength={140} onChange={(event) => setName(event.target.value)} /></label>
      <label className="field" onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
        event.preventDefault()
        if (!action.isPending) setFile(event.dataTransfer.files[0])
      }}>Drop a ZIP here or select a file<input key={file ? 'chosen' : 'empty'} type="file" accept=".zip,application/zip" disabled={action.isPending} onChange={(event) => setFile(event.target.files?.[0])} /></label>
      {file && <p>{file.name}</p>}
      <div className="row"><button className="primary" disabled={!file || action.isPending}>Upload ZIP</button>
        {controller.current && <button type="button" onClick={() => controller.current?.abort()}>Cancel upload</button>}
      </div>
      {controller.current && file && <p aria-live="polite">{sent >= file.size ? 'Validating archive…' : `Uploaded ${sent.toLocaleString()} of ${file.size.toLocaleString()} bytes`}</p>}
    </form>}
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
      <p>{row.repository}{(row.source_digest ?? row.commit_sha) && <> · <code>{row.source_digest ?? row.commit_sha}</code></>}</p>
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
