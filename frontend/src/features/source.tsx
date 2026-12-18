import { useQuery } from '@tanstack/react-query'
import { FileCode2, Folder, Network, Search } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { pages, publicDemo } from '../api/pages'
import { api } from '../api/client'
import { Busy, Empty, ErrorNotice, EvidencePanel, Heading } from '../ui'
import { useDemo } from './demo'
import { useLearningProgress } from './learningProgress'
import { learnFileUrl } from './learnStructure'

export function SourcePage({ id }: { id: string }) {
  const [params, setParams] = useSearchParams()
  const selected = params.get('path') ?? ''
  const [cursor, setCursor] = useState<string | null>(null)
  const demo = useDemo()
  const { save } = useLearningProgress(id, false)
  const initialLine = Number(params.get('line'))
  const start = Number.isInteger(initialLine) && initialLine > 0 && initialLine <= 1048576 ? initialLine : 1
  const ready = useQuery({
    queryKey: ['snapshot', id, 'readiness'], queryFn: ({ signal }) => api.readiness(id, signal),
  })
  const publicFiles = useQuery({
    queryKey: ['snapshot', id, 'browser-files'],
    queryFn: ({ signal }) => pages.files(id, signal), enabled: publicDemo,
  })
  const files = useQuery({
    queryKey: ['snapshot', id, 'source-files', cursor],
    queryFn: ({ signal }) => api.nodes(id, { kind: 'module', name: '', path: '', cursor }, signal),
    enabled: !publicDemo && ready.data?.graph_analyzed === true,
  })
  const source = useQuery({
    queryKey: ['snapshot', id, 'source-window', selected, start],
    queryFn: ({ signal }) => api.source(id, selected, start, null, signal),
    enabled: selected !== '',
  })
  const learning = publicDemo && params.get('mode') === 'learn'
  const requestedLearnFile = learning ? params.get('learn-file') : null
  const learnFile = requestedLearnFile && publicFiles.data?.includes(requestedLearnFile) ? requestedLearnFile : null
  function show(file: string, line?: number) {
    setParams({ path: file, ...(line ? { line: String(line) } : {}), ...(learning ? { mode: 'learn' } : {}),
      ...(learnFile ? { 'learn-file': learnFile } : {}) })
  }
  function open(file: string) {
    show(file)
  }
  const data = source.data
  const lastLine = data?.actual_range.end_line
  const folders = new Map<string, string[]>()
  for (const file of publicFiles.data ?? [...new Set(files.data?.items.map((item) => item.path))].sort()) {
    const folder = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : ''
    const siblings = folders.get(folder)
    if (siblings) siblings.push(file)
    else folders.set(folder, [file])
  }
  return <div className="page-stack">
    <Heading eyebrow="Snapshot" title="Source explorer">Choose a file to read its numbered lines at the saved commit.</Heading>
    {learnFile && <Link className="button quiet self-start" to={learnFileUrl(id, learnFile)}>Back to file connections in Learn</Link>}
    <div className="graph-layout">
      <section className="panel">
        <div className="panel-title"><FileCode2 size={16} /><h2>Source files</h2></div>
        <form className="pad stack" onSubmit={(event) => {
          event.preventDefault()
          const path = String(new FormData(event.currentTarget).get('path') ?? '').trim()
          if (path) open(path)
        }}>
          <label className="field">Exact file path<input key={selected} name="path" required maxLength={1024} defaultValue={selected} placeholder="src/package/module.py" /></label>
          <button type="submit"><Search size={15} /> Open file</button>
        </form>
        {(files.isError || publicFiles.isError) && <ErrorNotice error={files.error ?? publicFiles.error} />}
        {(files.data || publicFiles.data) && <><div className="file-tree">
          {[...folders].map(([folder, paths]) => <details key={folder} open>
            <summary><Folder size={15} /><code>{folder || 'Repository root'}</code></summary>
            <ul className="node-list">{paths.map((file) => <li key={file}><button type="button" title={file} aria-label={file} aria-pressed={selected === file} onClick={() => open(file)}><FileCode2 size={14} /><code>{file.split('/').at(-1)}</code></button></li>)}</ul>
          </details>)}
        </div>{files.data && <div className="pager">
          <button type="button" disabled={!cursor} onClick={() => setCursor(null)}>First page</button>
          <button type="button" disabled={!files.data.next_cursor} onClick={() => setCursor(files.data.next_cursor)}>Next</button>
        </div>}</>}
      </section>
      <section className="stack" aria-label="Source viewer">
        {!selected && <Empty>Choose a file or enter its repository-relative path.</Empty>}
        {selected && source.isPending && <Busy>Loading source</Busy>}
        {source.isError && <ErrorNotice error={source.error} />}
        {data && <EvidencePanel evidence={data} path={data.path} start={data.actual_range.start_line} end={lastLine ?? null} lines={data.lines} url={data.permalink}>
          {publicDemo && <div className="pad">
            <Link className="button quiet" to={'/snapshots/' + id + '/graph?' + new URLSearchParams({ file: data.path })}>
              <Network size={16} />See this file in the graph
            </Link>
          </div>}
        </EvidencePanel>}
        {!demo.readOnly && data?.actual_range.start_line != null && lastLine != null &&
          <form key={data.path + ':' + start} className="panel pad row" onSubmit={(event) => {
            event.preventDefault()
            const line = Number(new FormData(event.currentTarget).get('line'))
            save.mutate({ action: 'bookmark', path: data.path, line })
          }}>
            <label className="field">Line to bookmark
              <input name="line" type="number" required step={1} min={data.actual_range.start_line} max={lastLine} defaultValue={data.actual_range.start_line} />
            </label>
            <button type="submit" disabled={save.isPending}>Bookmark line</button>
          </form>}
        {!demo.readOnly && save.isSuccess && <p role="status">Bookmark saved to Learning.</p>}
        {!demo.readOnly && save.isError && <ErrorNotice error={save.error} />}
        {(start > 1 || lastLine === start + 199) && <div className="row">
          {start > 1 && <button type="button" onClick={() => show(selected, Math.max(1, start - 200))}>Previous lines</button>}
          {lastLine === start + 199 && <button type="button" onClick={() => show(selected, lastLine + 1)}>Next lines</button>}
        </div>}
      </section>
    </div>
  </div>
}
