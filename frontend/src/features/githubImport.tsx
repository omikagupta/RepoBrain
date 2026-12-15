import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { analyzeBrowser } from '../api/analyzeBrowser'
import { browserKey, browserProfile } from '../api/browserAnalysis'
import { removeBrowserSnapshot, saveBrowserSnapshot } from '../api/browserStorage'
import { importGitHub, importLimits } from '../api/githubImport'
import { documentLimits } from '../api/projectDocuments'
import { browserLibrary, refreshBrowserLibrary } from '../api/pages'
import { Busy, ErrorNotice, Heading } from '../ui'
import { useDemo } from './demo'

async function snapshotId(key: string) {
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))),
    byte => byte.toString(16).padStart(2, '0')).join('')
  return [hash.slice(0, 8), hash.slice(8, 12), '8' + hash.slice(13, 16), '8' + hash.slice(17, 20), hash.slice(20, 32)].join('-')
}

export function GitHubImportPage({ libraryOnly = false }: { libraryOnly?: boolean }) {
  const cache = useQueryClient()
  const navigate = useNavigate()
  const operation = useRef<AbortController | null>(null)
  const [params] = useSearchParams()
  const [url, setUrl] = useState(() => (params.get('repository') ?? '').slice(0, 200))
  const [revision, setRevision] = useState(() => (params.get('ref') ?? '').slice(0, 200))
  const [progress, setProgress] = useState('')
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const [notice, setNotice] = useState('')
  const { loading } = useDemo()
  const { snapshots, storageIssue } = browserLibrary()
  useEffect(() => () => operation.current?.abort(), [])

  async function sync() {
    await refreshBrowserLibrary()
    await cache.invalidateQueries({ queryKey: ['local-demo-config'] })
  }

  async function run() {
    if (operation.current || removing) return
    const controller = new AbortController()
    operation.current = controller
    const timeout = AbortSignal.timeout(30_000)
    setError(null)
    setNotice('')
    try {
      const result = await importGitHub(url, revision, AbortSignal.any([controller.signal, timeout]), setProgress)
      const profile = browserProfile(result.files)
      const key = browserKey(result.snapshot, profile)
      result.snapshot.snapshot_id = await snapshotId(key)
      setProgress('Analysing definitions and imports')
      const analysis = await analyzeBrowser(result, controller.signal)
      setProgress('Saving the completed snapshot in this browser')
      await saveBrowserSnapshot({ ...result, ...profile, key, analysis }, controller.signal)
      cache.removeQueries({ queryKey: ['snapshot', result.snapshot.snapshot_id] })
      await sync()
      if (!controller.signal.aborted) navigate('/snapshots/' + result.snapshot.snapshot_id + '/overview')
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof DOMException && failure.name === 'TimeoutError'
        ? new Error('The import took too long. Try a smaller repository or open Tomli.')
        : failure instanceof Error ? failure : new Error('Import or storage failed. Try again, or open Tomli.'))
    } finally {
      operation.current = null
      setProgress('')
    }
  }

  async function remove(key?: string) {
    if (operation.current || removing) return
    if (!window.confirm(key ? 'Delete this saved snapshot from this browser?' : 'Clear all imported snapshots from this browser?')) return
    setRemoving(true)
    setError(null)
    try {
      await removeBrowserSnapshot(key)
      for (const item of snapshots) if (!key || item.key === key) cache.removeQueries({ queryKey: ['snapshot', item.snapshot.snapshot_id] })
      await sync()
      setNotice(key ? 'Snapshot deleted.' : 'Browser library cleared.')
    } catch {
      setError(new Error('The browser could not update local storage. Try again.'))
    } finally { setRemoving(false) }
  }

  return <div className="page-stack">
    <Heading eyebrow="Browser workspace" title={libraryOnly ? 'My repositories' : 'Explore a GitHub repository'}>{libraryOnly
      ? 'Reopen or remove repositories saved on this device.'
      : 'Import a small public Python, JavaScript, TypeScript, Java, C or C++ repository, then choose Learn or Analyse.'}</Heading>
    {libraryOnly ? <Link className="button primary self-start" to="/import">Explore repositories</Link> :
    <form className="panel pad stack" onSubmit={(event) => { event.preventDefault(); void run() }}>
      <label className="field">Public GitHub repository URL<input required type="url" maxLength={200} value={url} disabled={!!progress || removing}
        placeholder="https://github.com/owner/repository" onChange={(event) => setUrl(event.target.value)} /></label>
      <label className="field">Branch, tag or commit (optional)<input maxLength={200} value={revision} disabled={!!progress || removing}
        placeholder="Default branch" onChange={(event) => setRevision(event.target.value)} /></label>
      <details><summary>Which repositories fit?</summary><p>Up to {importLimits.entries.toLocaleString()} tree entries and {importLimits.files} source files across Python, JavaScript, TypeScript, Java, C and C++, with 128 KiB per source file and 2 MiB of source total. Learn can also retain up to {documentLimits.files} project documents, with 32 KiB per file and 128 KiB total. Requires a recognized permissive license.</p></details>
      <div className="row"><button className="primary" disabled={!!progress || removing}>Import and analyse</button>
        {progress && <button type="button" disabled={progress === 'Cancelling import'} onClick={() => {
          operation.current?.abort()
          setProgress('Cancelling import')
        }}>Cancel import</button>}
      </div>
    </form>}
    {progress && <Busy>{progress}</Busy>}
    {error && <ErrorNotice error={error} />}
    {notice && <p role="status">{notice}</p>}
    <section className="panel pad stack" aria-labelledby="browser-library">
      <h2 id="browser-library">Saved in this browser</h2>
      <p>Reopen up to five imported snapshots on this device. Browser settings and storage cleanup can remove them.</p>
      {loading && <Busy>Opening the browser library</Busy>}
      {storageIssue && <p className="notice" role="status">{storageIssue}</p>}
      {!loading && !snapshots.length && <p>No saved imports yet.</p>}
      {snapshots.map(item => <div key={item.key} className="row">
        <Link to={'/snapshots/' + item.snapshot.snapshot_id + '/overview'}>{item.snapshot.repository} · <code>{item.snapshot.commit_sha.slice(0, 10)}</code></Link>
        {!libraryOnly && <button type="button" disabled={!!progress || removing} onClick={() => {
          setUrl('https://github.com/' + item.snapshot.repository)
          setRevision(item.snapshot.commit_sha)
          setNotice('Repository and commit loaded. Select Import and analyse to run it again.')
        }}>Re-import</button>}
        <button type="button" disabled={!!progress || removing} aria-label={'Delete ' + item.snapshot.repository} onClick={() => { void remove(item.key) }}>Delete</button>
      </div>)}
      <div className="row"><button type="button" disabled={loading || !!progress || removing || (!snapshots.length && !storageIssue)} onClick={() => { void remove() }}>Clear browser storage</button>
        <Link to="/workbench">Open Tomli</Link></div>
    </section>
  </div>
}
