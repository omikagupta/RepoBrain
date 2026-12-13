import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { importGitHub, importLimits } from '../api/githubImport'
import { importedSnapshot, keepImportedSnapshot } from '../api/pages'
import { Busy, ErrorNotice, Heading } from '../ui'

export function GitHubImportPage() {
  const cache = useQueryClient()
  const navigate = useNavigate()
  const operation = useRef<AbortController | null>(null)
  const [url, setUrl] = useState('')
  const [revision, setRevision] = useState('')
  const [progress, setProgress] = useState('')
  const [error, setError] = useState<Error | null>(null)
  useEffect(() => () => operation.current?.abort(), [])

  async function run() {
    if (operation.current) return
    const controller = new AbortController()
    operation.current = controller
    const timeout = AbortSignal.timeout(30_000)
    setError(null)
    try {
      const result = await importGitHub(url, revision, AbortSignal.any([controller.signal, timeout]), setProgress)
      controller.signal.throwIfAborted()
      const previous = importedSnapshot()
      keepImportedSnapshot(result)
      if (previous) cache.removeQueries({ queryKey: ['snapshot', previous.snapshot.snapshot_id] })
      await cache.invalidateQueries({ queryKey: ['local-demo-config'] })
      if (!controller.signal.aborted) navigate('/snapshots/' + result.snapshot.snapshot_id + '/overview')
    } catch (failure) {
      if (!controller.signal.aborted) setError(timeout.aborted
        ? new Error('The import took too long. Try a smaller repository or open Tomli.')
        : failure instanceof Error ? failure : new Error('Import failed. Check your connection and try again.'))
    } finally {
      operation.current = null
      setProgress('')
    }
  }

  return <div className="page-stack">
    <Heading eyebrow="Browser workspace" title="Explore a GitHub repository">Open a small public Python repository and look up its code at one fixed commit.</Heading>
    <form className="panel pad stack" onSubmit={(event) => { event.preventDefault(); void run() }}>
      <label className="field">Public GitHub repository URL<input required type="url" maxLength={200} value={url} disabled={!!progress}
        placeholder="https://github.com/owner/repository" onChange={(event) => setUrl(event.target.value)} /></label>
      <label className="field">Branch, tag or commit (optional)<input maxLength={200} value={revision} disabled={!!progress}
        placeholder="Default branch" onChange={(event) => setRevision(event.target.value)} /></label>
      <p>Up to {importLimits.entries.toLocaleString()} tree entries and {importLimits.files} Python files, with 128 KiB per file and 2 MiB total. Requires a recognized permissive license.</p>
      <p>One import stays in this tab until you refresh or replace it. Search and source browsing are available for imported files. Open Tomli to explore a prepared dependency graph.</p>
      <div className="row"><button className="primary" disabled={!!progress}>Import repository</button>
        {progress && <button type="button" onClick={() => {
          operation.current?.abort()
          setProgress('Cancelling import')
        }}>Cancel import</button>}
      </div>
    </form>
    {progress && <Busy>{progress}</Busy>}
    {error && <ErrorNotice error={error} />}
  </div>
}
