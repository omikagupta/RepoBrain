import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import type { LibraryCard, SessionDetail } from '../api/client'
import { Busy, Empty, ErrorNotice, Heading } from '../ui'
import { useDemo } from './demo'

export function sessionExport(chat: SessionDetail, snapshot: Pick<LibraryCard, 'repository' | 'snapshot_id' | 'commit_sha' | 'source_digest'>, format: 'json' | 'md') {
  const turns = chat.turns.map(({ answer }) => ({
    question: answer.question, mode: answer.retrieval.mode, status: answer.status,
    claims: answer.claims, limitations: answer.limitations,
    citations: answer.citations.map((item) => ({
      id: item.citation_id, path: item.path, start: item.start_line, end: item.end_line,
    })),
  }))
  if (format === 'json') return JSON.stringify({
    title: chat.title, repository: snapshot.repository, snapshot_id: snapshot.snapshot_id,
    commit_sha: snapshot.commit_sha, source_digest: snapshot.source_digest, turns,
  }, null, 2)
  // Escape arbitrary text before embedding it in Markdown.
  const safe = (value: string) => value.replace(/[&<>]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char]!)
    .replace(/[\\`*_{}[\]()#+\-.!|~]/g, '\\$&').replace(/\r?\n/g, ' ')
  return [
    '# ' + safe(chat.title),
    safe(snapshot.repository) + ' · ' + safe(snapshot.source_digest ?? snapshot.commit_sha),
    ...turns.flatMap((turn) => [
      '## ' + safe(turn.question), safe(turn.mode + ' · ' + turn.status),
      ...turn.claims.map((claim) => safe(claim.kind + ' · ' + claim.text + ' [' + claim.citations.join(', ') + ']')),
      ...turn.limitations.map((item) => '- ' + safe(item)),
      ...turn.citations.map((item) => '- ' + safe(`${item.id} · ${item.path}:${item.start}–${item.end}`)),
    ]),
  ].join('\n\n')
}

export function SessionLibrary() {
  const demo = useDemo()
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  const [repository, setRepository] = useState('')
  const [pinned, setPinned] = useState('')
  const [archived, setArchived] = useState(false)
  const [sort, setSort] = useState('updated')
  const [offset, setOffset] = useState(0)
  const client = useQueryClient()
  useEffect(() => {
    const timer = setTimeout(() => { setQuery(text.trim()); setOffset(0) }, 250)
    return () => clearTimeout(timer)
  }, [text])
  const filters = new URLSearchParams({ q: query, repository: repository.trim(), sort, archived: String(archived), offset: String(offset) })
  if (pinned) filters.set('pinned', pinned)
  const list = useQuery({
    queryKey: ['session-library', filters.toString()], enabled: !demo.readOnly,
    queryFn: ({ signal }) => api.sessionLibrary(filters, signal),
  })
  const organize = useMutation({
    mutationFn: ({ item, action }: { item: LibraryCard; action: 'pin' | 'archive' }) =>
      api.organizeSession(item.snapshot_id, item.id, action, !(action === 'pin' ? item.pinned : item.archived)),
    onSuccess: async () => {
      setOffset(0)
      await client.invalidateQueries({ queryKey: ['session-library'] })
    },
  })
  const download = useMutation({
    mutationFn: async ({ item, format }: { item: LibraryCard; format: 'json' | 'md' }) => {
      const chat = await api.readSession(item.snapshot_id, item.id, new AbortController().signal)
      const url = URL.createObjectURL(new Blob([sessionExport(chat, item, format)], { type: 'text/plain;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = url
      link.download = 'repobrain-conversation.' + format
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    },
  })
  if (demo.readOnly) return demo.loading ? <Busy>Loading workspace</Busy> : <Empty>Conversation library is unavailable in this demo.</Empty>
  return <div className="page-stack">
    <Heading eyebrow="Workspace" title="Conversation library">Find and organize saved conversations across your snapshots.</Heading>
    <div className="panel pad stack">
      <label className="field">Search titles and questions<input maxLength={100} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <label className="field">Repository<input maxLength={282} value={repository} placeholder="owner/name" onChange={(e) => { setRepository(e.target.value); setOffset(0) }} /></label>
      <div className="row">
        <label className="field">Status<select value={String(archived)} onChange={(e) => { setArchived(e.target.value === 'true'); setOffset(0) }}><option value="false">Active</option><option value="true">Archived</option></select></label>
        <label className="field">Pinned<select value={pinned} onChange={(e) => { setPinned(e.target.value); setOffset(0) }}><option value="">All</option><option value="true">Pinned</option><option value="false">Unpinned</option></select></label>
        <label className="field">Sort<select value={sort} onChange={(e) => { setSort(e.target.value); setOffset(0) }}><option value="updated">Last updated</option><option value="title">Title</option></select></label>
      </div>
    </div>
    {list.isPending && <Busy>Loading conversations</Busy>}
    {[list.error, organize.error, download.error].map((error, index) => error && <ErrorNotice key={index} error={error} />)}
    {list.data?.items.length === 0 && <Empty>{query || repository || pinned ? 'No conversations match these filters.' : archived ? 'No archived conversations.' : 'No saved conversations.'}</Empty>}
    {list.data?.items.map((item) => <article key={item.id} className="panel pad stack">
      <h2><Link to={`/snapshots/${item.snapshot_id}/answers?session=${item.id}`}>{item.title}</Link></h2>
      <p>{item.repository} · <code title={item.source_digest ?? item.commit_sha}>{(item.source_digest ?? item.commit_sha).slice(0, 12)}</code> · {item.message_count} messages · <time dateTime={item.updated_at}>{new Date(item.updated_at).toLocaleString()}</time></p>
      <div className="row">
        <button type="button" disabled={organize.isPending} onClick={() => organize.mutate({ item, action: 'pin' })}>{item.pinned ? 'Unpin' : 'Pin'}</button>
        <button type="button" disabled={organize.isPending} onClick={() => organize.mutate({ item, action: 'archive' })}>{item.archived ? 'Restore' : 'Archive'}</button>
        {(['md', 'json'] as const).map((format) => <button key={format} type="button" disabled={download.isPending}
          onClick={() => download.mutate({ item, format })}>Export {format === 'md' ? 'Markdown' : 'JSON'}</button>)}
      </div>
    </article>)}
    <div className="row">
      <button type="button" disabled={offset === 0 || list.isFetching} onClick={() => setOffset(Math.max(0, offset - 10))}>Previous</button>
      <button type="button" disabled={list.data?.next_offset == null || list.isFetching} onClick={() => setOffset(list.data?.next_offset ?? 0)}>Next</button>
    </div>
  </div>
}
