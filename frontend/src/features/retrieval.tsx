import { useId, useLayoutEffect, useRef, useState } from 'react'
import { hosted } from './auth'
import { publicDemo } from '../api/pages'
import type { FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleStop, FileCode2, Search, Sparkles } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../api/client'
import type { SessionDetail } from '../api/client'
import { uuidPattern } from '../api/validation'
import { sourceCitation } from './learningPath'
import { questionDraft } from './workspaceLinks'
import type { Answer, Mode, SearchResponse } from '../api/contracts'
import { Busy, Empty, ErrorNotice, EvidencePanel, Heading, ModeSelect, Policies, ProvenancePanel, modes } from '../ui'

interface ConversationContext { readonly questions: readonly string[]; readonly reference: string | null }
type AnswerCitation = Answer['citations'][number]
interface TurnOperation { id: string; revision: number; replace: boolean }
interface Submission { text: string; mode: Mode; limit: number; sequence: number; context?: ConversationContext; operation?: TurnOperation }
function useSubmission<T>(id: string, name: string, execute: (input: Submission, signal: AbortSignal) => Promise<T>) {
  const instance = useId()
  const [sequence, setSequence] = useState(0)
  const [submission, setSubmission] = useState<Submission | null>(null)
  const [cancelledSubmission, setCancelledSubmission] = useState<Submission | null>(null)
  const queryClient = useQueryClient()
  const key = ['snapshot', id, name, instance, submission] as const
  const result = useQuery({
    queryKey: key, enabled: submission !== null,
    queryFn: ({ signal }) => execute(submission!, signal),
    retry: false, gcTime: 0, staleTime: Infinity, refetchOnReconnect: false,
  })
  const running = submission !== null && (result.isFetching || result.isPending)
  function submit(text: string, mode: Mode, limit = 10, context?: ConversationContext, operation?: TurnOperation) {
    if (running || !text.trim() || text.includes('\0')) return false
    setSequence(sequence + 1)
    setSubmission({ text: text.trim(), mode, limit, sequence, context, operation })
    setCancelledSubmission(null)
    return true
  }
  function cancel() {
    void queryClient.cancelQueries({ queryKey: key, exact: true })
    setSubmission(null)
    setCancelledSubmission(submission)
  }
  return { result, running, cancelled: cancelledSubmission !== null, cancelledSubmission, submission, submit, cancel }
}

export function SearchPage({ id, canDraft = false }: { id: string; canDraft?: boolean }) {
  const [params] = useSearchParams()
  const [text, setText] = useState(() => publicDemo ? (params.get('q') ?? '').slice(0, 256) : '')
  const [mode, setMode] = useState<Mode>('lexical')
  const [limit, setLimit] = useState('10')
  const [selection, setSelection] = useState<string | null>(null)
  const request = useSubmission<SearchResponse>(id, 'search', (input, signal) => api.search(id, input.mode, input.text, input.limit, signal))
  const results = request.result.data
  const hit = results?.results.find((item) => item.chunk_id === selection) ?? results?.results[0]
  const submittedMode = modes.find((entry) => entry.id === request.submission?.mode)
  return <div className="page-stack">
    <Heading eyebrow={publicDemo ? 'Saved source' : 'Retrieval'} title="Code search">{publicDemo ? 'Find a function, class or word in this snapshot. Choose a match to read its source.' : 'Find source evidence in this snapshot using one of the available retrieval modes.'}</Heading>
    <form className="panel pad stack" onSubmit={(e: FormEvent) => {
      e.preventDefault()
      if (Number(limit) >= 1 && Number(limit) <= 30 && request.submit(text, mode, Number(limit))) setSelection(null)
    }}>
      <label className="field">Search query<input placeholder="Search a symbol, concept, or code token" required maxLength={mode === 'vector' ? 512 : 256} value={text} onChange={(event) => setText(event.target.value)} /></label>
      <div className="form-row">{publicDemo
        ? <details><summary>How search works</summary><p>All search words must appear in the same excerpt. Semantic search and AI answers require the local app.</p></details>
        : hosted
        ? <p>Lexical search is available. Vector, hybrid, graph-enhanced retrieval and AI answers are disabled in hosted mode.</p>
        : <ModeSelect mode={mode} onChange={setMode} />}
        <label className="field limit">Result limit<input type="number" min={1} max={30} required value={limit} onChange={(e) => setLimit(e.target.value)} /></label>
        <button className="primary" disabled={request.running || !text.trim()}><Search size={16} /> Search</button>
        {request.running && <button type="button" onClick={request.cancel}><CircleStop size={16} /> Cancel search</button>}
      </div>
    </form>
    {request.running && <Busy>Searching pinned source</Busy>}
    {request.cancelled && <Empty>Search cancelled.</Empty>}
    {request.result.isError && <ErrorNotice error={request.result.error} />}
    {!request.running && !request.result.isError && !results && !request.cancelled && <Empty>Enter a function name or a word from the code to start searching.</Empty>}
    {results && <section className="stack" aria-label="Search results">
      <div className="result-heading"><div><h2>{results.results.length} {results.results.length === 1 ? 'result' : 'results'}</h2><p className="muted">{submittedMode?.title} for “{results.query}”. Scores are specific to the selected mode.</p></div><Policies policy={results} /></div>
      {results.traversal?.truncated && <p className="notice">Graph expansion reached a server limit. Results include the bounded portion.</p>}
      {!results.results.length && <Empty>No source matched this query in the selected mode.</Empty>}
      {hit && <div className="result-workbench">
        <section aria-label="Ranked matches" className="panel result-list">
          <div className="panel-title"><FileCode2 size={16} /><h2>Ranked matches</h2></div>
          <ul className="node-list" onKeyDown={(event) => {
            if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
            const buttons = Array.from(event.currentTarget.querySelectorAll('button'))
            const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
              : Math.max(0, Math.min(buttons.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))
            event.preventDefault()
            buttons[next]?.focus()
          }}>{results.results.map((item) => <li key={item.chunk_id}>
            <button type="button" aria-pressed={item.chunk_id === hit.chunk_id} onClick={() => setSelection(item.chunk_id)}>
              <span className="rank">#{item.rank}</span><span><code>{item.path}</code><small>Lines {item.start_line}–{item.end_line}</small></span>
            </button>
          </li>)}</ul>
        </section>
        <article className="result">
        <div className="result-meta"><strong>{publicDemo ? 'Matching token occurrences' : submittedMode?.score} <code>{publicDemo ? hit.score : hit.score.toPrecision(6)}</code></strong>
          {hit.channels?.map((channel) => <span key={channel} className="badge">{channel}</span>)}
          {hit.lexical_rank != null && <span>Lexical rank {hit.lexical_rank} · <code>{hit.lexical_score?.toPrecision(6)}</code></span>}
          {hit.vector_rank != null && <span>Vector rank {hit.vector_rank} · <code>{hit.vector_score?.toPrecision(6)}</code></span>}
          {hit.hybrid_rank != null && <span>Hybrid rank {hit.hybrid_rank} · <code>{hit.hybrid_score?.toPrecision(6)}</code></span>}
          {hit.graph_contribution !== undefined && <span>Graph contribution <code>{hit.graph_contribution.toPrecision(6)}</code></span>}
        </div>
        <EvidencePanel evidence={hit} path={hit.path} start={hit.start_line} end={hit.end_line} text={hit.text} url={hit.permalink}>
          {hit.provenance && <ProvenancePanel snapshot={id} provenance={hit.provenance} />}
        </EvidencePanel>
        <Link className="button self-start" to={'/snapshots/' + id + '/source?' + new URLSearchParams({ path: hit.path, line: String(hit.start_line) })}>Open in source explorer</Link>
        {canDraft && <Link className="button self-start" to={questionDraft(id, hit.path)}>Draft a question about this file</Link>}
      </article></div>}
    </section>}
  </div>
}

export function AnswerPage({ id }: { id: string }) {
  const [conversation, setConversation] = useState(0)
  return <Conversation key={id + '/' + conversation} id={id} clear={() => setConversation(conversation + 1)} />
}

export function SavedAnswers({ id, repository, revision, generationDisabled = false }: {
  id: string; repository: string; revision: string; generationDisabled?: boolean
}) {
  const [params, setParams] = useSearchParams()
  const draft = (params.get('draft') ?? '').replaceAll('\0', '').slice(0, 256)
  const [offset, setOffset] = useState(0)
  const [title, setTitle] = useState<string | null>(null)
  const client = useQueryClient()
  const listKey = ['snapshot', id, 'sessions']
  const list = useQuery({ queryKey: [...listKey, offset], queryFn: ({ signal }) => api.sessions(id, offset, signal) })
  const active = params.get('session') ?? list.data?.items[0]?.id ?? ''
  const listRefresh = () => client.invalidateQueries({ queryKey: listKey })
  const open = (chat: string, keepDraft = false) => {
    setTitle(null)
    setParams(keepDraft && draft ? { session: chat, draft } : { session: chat })
  }
  const detailKey = ['snapshot', id, 'session', active]
  const detail = useQuery({
    queryKey: detailKey, enabled: uuidPattern.test(active), gcTime: 0,
    queryFn: ({ signal }) => api.readSession(id, active, signal),
  })
  const create = useMutation({
    mutationFn: () => api.startSession(id),
    onSuccess: (chat) => { setOffset(0); open(chat.id, true); void listRefresh() },
  })
  const rename = useMutation({
    mutationFn: ({ chat, name }: { chat: string; name: string }) => api.renameSession(id, chat, name),
    onSuccess: (chat) => {
      client.setQueryData<SessionDetail>(['snapshot', id, 'session', chat.id], (old) => old && { ...old, ...chat })
      setTitle(null)
      void listRefresh()
    },
  })
  const remove = useMutation({
    mutationFn: (chat: string) => api.deleteSession(id, chat),
    onSuccess: async () => { await listRefresh(); setParams({}); setTitle(null) },
  })
  const busy = create.isPending || rename.isPending || remove.isPending
  return <div className="graph-layout">
    <aside className="panel pad stack" aria-label="Saved conversations">
      <h2>Conversations</h2>
      <p><strong>{repository}</strong><br /><code title={revision}>{revision.slice(0, 12)}</code></p>
      {!generationDisabled && <button type="button" disabled={busy} onClick={() => create.mutate()}>Create conversation</button>}
      <Link to="/conversations">Conversation library</Link>
      {list.isPending && <Busy>Loading conversations</Busy>}
      {busy && <Busy>Saving conversation changes</Busy>}
      {[list.error, create.error, rename.error, remove.error].map((error, index) => error && <ErrorNotice key={index} error={error} />)}
      <ul className="node-list">{list.data?.items.map((chat) => <li key={chat.id}>
        <button type="button" aria-current={active === chat.id ? 'true' : undefined} aria-pressed={active === chat.id}
          disabled={busy} onClick={() => open(chat.id)}>
          <span><strong>{chat.title}</strong><small>{chat.message_count} messages · {new Date(chat.updated_at).toLocaleString()}</small></span>
        </button>
      </li>)}</ul>
      <div className="row">
        <button type="button" disabled={offset === 0 || list.isFetching} onClick={() => setOffset(Math.max(0, offset - 10))}>Previous</button>
        <button type="button" disabled={list.data?.next_offset == null || list.isFetching}
          onClick={() => { if (list.data?.next_offset != null) setOffset(list.data.next_offset) }}>Next</button>
      </div>
      {detail.data && <>
        {title === null ? <button type="button" onClick={() => setTitle(detail.data.title)}>Rename conversation</button> :
          <form className="stack" onSubmit={(event) => {
            event.preventDefault()
            if (title.trim()) rename.mutate({ chat: active, name: title.trim() })
          }}>
            <label className="field">Conversation title<input required maxLength={100} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
            <button disabled={busy || !title.trim()}>Save title</button>
            <button type="button" onClick={() => setTitle(null)}>Cancel rename</button>
          </form>}
        <button type="button" disabled={busy} onClick={() => {
          if (window.confirm('Permanently delete this saved conversation?')) remove.mutate(active)
        }}>Delete conversation</button>
      </>}
    </aside>
    {detail.data ? <Conversation key={active} id={id} saved={detail.data} onSaved={listRefresh} initialDraft={draft}
      onSubmitted={() => { if (params.has('draft')) setParams({ session: active }, { replace: true }) }}
      generationDisabled={generationDisabled || detail.data.archived}
      clear={() => create.mutate()} /> :
      detail.isError ? <ErrorNotice error={detail.error} /> :
      active ? <Busy>Restoring saved messages</Busy> :
      <div className="stack"><Heading eyebrow="Evidence-grounded generation" title="AI answers">{generationDisabled ? 'AI generation is unavailable. You can reopen saved conversations.' : 'Create a conversation to ask questions about this snapshot.'}</Heading></div>}
  </div>
}

function Conversation({ id, clear, saved, onSaved, initialDraft = '', onSubmitted, generationDisabled = false }: {
  id: string; clear: () => void; saved?: SessionDetail; onSaved?: () => Promise<unknown>; initialDraft?: string
  onSubmitted?: () => void; generationDisabled?: boolean
}) {
  const [text, setText] = useState(initialDraft)
  const [mode, setMode] = useState<Mode>('graph-enhanced')
  const [citation, setCitation] = useState<AnswerCitation | null>(null)
  const [reference, setReference] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [history, setHistory] = useState(() => saved?.turns.slice(0, -1).map((turn) => turn.answer) ?? [])
  const [restored] = useState(() => saved?.turns.at(-1))
  const revision = useRef(saved?.revision ?? 0)
  const transcript = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const nearBottom = useRef(true)
  const request = useSubmission<Answer>(id, 'answer', async (input, signal) => {
    if (saved && input.operation) {
      const result = await api.saveTurn(id, saved.id, {
        snapshot_id: id, question: input.text, retrieval_mode: input.mode,
        previous_questions: [...(input.context?.questions ?? [])], reference: input.context?.reference ?? null,
        revision: input.operation.revision, request_id: input.operation.id, replace_latest: input.operation.replace,
      }, signal)
      if (!signal.aborted) { revision.current = result.revision; void onSaved?.() }
      return result.answer
    }
    return input.context?.questions.length
      ? api.followUp(id, input.text, input.mode, [...input.context.questions], input.context.reference, signal)
      : api.answer(id, input.text, input.mode, signal)
  })
  const pending = request.submission ?? request.cancelledSubmission
  const answer = pending ? request.result.data : restored?.answer
  const latest: Submission | undefined = pending ?? (restored && {
    text: restored.request.question, mode: restored.request.retrieval_mode, sequence: 0, limit: 10,
    context: { questions: restored.request.previous_questions, reference: restored.request.reference },
  })
  const operation = (replace: boolean) => saved ? { id: crypto.randomUUID(), revision: revision.current, replace } : undefined

  useLayoutEffect(() => {
    const el = transcript.current
    if (el && nearBottom.current) el.scrollTop = el.scrollHeight
  }, [history, latest?.text, answer, request.running, request.result.isError])

  function send() {
    if (generationDisabled) return
    if (editing && !latest) return
    const previous = !editing && answer ? [...history, answer].slice(-8) : history
    const questions = editing ? latest?.context?.questions ?? [] : previous.slice(-3).map((turn) => turn.question)
    if (!request.submit(text, mode, undefined, { questions, reference },
      operation(editing && (!!answer || !!latest?.operation?.replace)))) return
    onSubmitted?.()
    setHistory(previous)
    setReference(null)
    setEditing(false)
    setText('')
  }

  function repeat() {
    if (latest) request.submit(latest.text, latest.mode, latest.limit, latest.context,
      answer ? operation(true) : latest.operation)
  }

  function inspect(item: AnswerCitation) {
    setCitation(item)
    setReference(item.path.slice(0, 256))
  }

  return <div className="page-stack">
    <Heading eyebrow="AI-generated answers" title="AI answers">Ask a question about this repository and inspect the source behind each claim.</Heading>
    {!saved && <button type="button" className="self-start" onClick={() => {
      if ((latest || history.length || text.trim()) && !window.confirm('Clear this conversation?')) return
      request.cancel()
      clear()
    }}>New conversation</button>}
    <div className="answer-layout chat-workspace">
      <div className="stack">
        <div ref={transcript} className="chat-transcript stack" role="region" aria-label="Conversation" tabIndex={0}
          onScroll={(event) => {
            const el = event.currentTarget
            nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64
          }}>
          {!latest && !history.length && <Empty>Ask a question to start the conversation.</Empty>}
          {history.length > 0 && <section className="stack" aria-label="Conversation history">
            {history.map((turn, index) => <div className="stack" key={index}>
              <UserTurn question={turn.question} />
              <AssistantTurn answer={turn} citation={citation} onInspect={inspect} />
            </div>)}
          </section>}
          {latest && <UserTurn question={latest.text} />}
          {answer && <AssistantTurn answer={answer} citation={citation} onInspect={inspect} latest />}
          {request.running && <Busy>{saved ? 'Generating and saving answer' : 'Generating an answer from pinned source evidence'}</Busy>}
          {request.cancelled && <Empty>Browser request cancelled. Upstream computation or billing may continue.</Empty>}
          {request.result.isError && <ErrorNotice error={request.result.error} />}
          {!generationDisabled && latest && !request.running && !editing && <div className="row">
            <button type="button" onClick={repeat}>{answer ? 'Regenerate answer' : 'Retry answer'}</button>
            <button type="button" onClick={() => {
              setText(latest.text)
              setMode(latest.mode)
              setReference(latest.context?.reference ?? null)
              setEditing(true)
              composer.current?.focus()
            }}>Edit latest question</button>
          </div>}
          {latest?.context?.questions.length ? <details>
            <summary>Follow-up context · {latest.context.questions.length} previous questions</summary>
            {latest.context.reference && <p>Source reference · <code>{latest.context.reference}</code></p>}
            <ul>{latest.context.questions.map((question, index) => <li key={index}>{question}</li>)}</ul>
          </details> : null}
        </div>
        {!generationDisabled && answer && !editing && <div className="row" aria-label="Suggested follow-up questions">
          {['How does it work?', 'What depends on it?', 'What should I read next?'].map((question) =>
            <button type="button" key={question} onClick={() => { setText(question); composer.current?.focus() }}>{question}</button>)}
        </div>}
        {generationDisabled ? <p>Generation is unavailable for this conversation.</p> :
        <form className="panel pad stack" onSubmit={(event) => { event.preventDefault(); send() }}>
          <div className="field">
            <label htmlFor="repository-question">Repository question</label>
            <textarea ref={composer} id="repository-question" aria-describedby="question-length" required maxLength={256}
              value={text} placeholder="How does repository ingestion work?" onChange={(event) => setText(event.target.value)} />
            <small id="question-length">{text.length}/256 characters</small>
          </div>
          {reference && <div className="row">
            <span>Selected source reference · <code>{reference}</code></span>
            <button type="button" onClick={() => setReference(null)}>Remove reference</button>
          </div>}
          <div className="form-row">
            <ModeSelect mode={mode} onChange={setMode} />
            <button className="primary" disabled={request.running || !text.trim()}>
              <Sparkles size={16} /> {editing ? 'Resubmit question' : 'Ask RepoBrain'}
            </button>
            {editing && <button type="button" onClick={() => { setEditing(false); setText(''); setReference(null) }}>Cancel edit</button>}
            {request.running && <button type="button" onClick={request.cancel}><CircleStop size={16} /> Cancel answer</button>}
          </div>
        </form>}
        <p className="notice plain-note">Check each citation before relying on an answer. A configured remote provider receives the question, any resolved topic, and selected source excerpts.</p>
      </div>
      {citation ? <EvidencePanel key={citation.chunk_id} evidence={citation} path={citation.path} start={citation.start_line}
        end={citation.end_line} text={citation.text} url={citation.permalink}>
        {citation.provenance && <ProvenancePanel snapshot={id} provenance={citation.provenance} />}
        <Link to={sourceCitation(id, { path: citation.path, line: citation.start_line })}>Open in Source Explorer</Link>
      </EvidencePanel> : <section className="panel pad" aria-label="Evidence inspector">
        <h2><FileCode2 size={17} /> Evidence inspector</h2>
        <p className="muted">Select an evidence ID to open the canonical source.</p>
      </section>}
    </div>
  </div>
}

function UserTurn({ question }: { question: string }) {
  return <div className="panel pad chat-user"><strong>You</strong><p className="answer-question">{question}</p></div>
}

function AssistantTurn({ answer, citation, onInspect, latest = false }: {
  answer: Answer; citation: AnswerCitation | null; onInspect: (item: AnswerCitation) => void; latest?: boolean
}) {
  const [copyStatus, setCopyStatus] = useState('')
  async function copy() {
    const claims = answer.claims.map((claim) => claim.kind + ' · ' + claim.text + ' [' + claim.citations.join(', ') + ']')
    const sources = answer.citations.map((item) =>
      item.citation_id + ' · ' + item.path + ':' + item.start_line + '–' + item.end_line + ' @ ' + item.commit_sha,
    )
    try {
      await navigator.clipboard.writeText([
        ...(claims.length ? claims : ['Insufficient evidence']), ...answer.limitations, ...sources,
      ].join('\n'))
      setCopyStatus('Answer copied.')
    } catch {
      setCopyStatus('Clipboard unavailable.')
    }
  }
  return <section className="panel" aria-label={latest ? 'Grounded answer' : 'Previous answer'}>
    <div className="panel-title"><Sparkles size={17} /><h2>{answer.status === 'answered' ? 'Generated answer' : 'Insufficient evidence'}</h2></div>
    <div className="pad stack">
      {answer.claims.map((claim, index) => <div className="claim" key={index}>
        <span className={'badge ' + claim.kind}>{claim.kind}</span><p>{claim.text}</p>
        <div className="pills">{claim.citations.map((key) => {
          const item = answer.citations.find((entry) => entry.citation_id === key)
          return item && <button type="button" key={key} aria-pressed={citation === item} className="evidence-id" onClick={() => onInspect(item)}>{key}</button>
        })}</div>
      </div>)}
      {answer.limitations.length > 0 && <div><h3>Evidence limitations</h3><ul className="bullets">{answer.limitations.map((entry, index) => <li key={index}>{entry}</li>)}</ul></div>}
      {answer.context_truncated && <p className="notice">The evidence context was truncated to fit its budget.</p>}
      <div className="sub-divider telemetry">
        <span>{modes.find((entry) => entry.id === answer.retrieval.mode)?.title ?? answer.retrieval.mode}</span>
        <span>{answer.included_evidence_count}/{answer.retrieved_count} evidence chunks · {answer.evidence_bytes.toLocaleString()} bytes</span>
        <span>Retrieval {answer.retrieval_ms.toFixed(1)} ms {answer.generation_ms != null && '· generation ' + answer.generation_ms.toFixed(1) + ' ms'}</span>
        {answer.usage?.input_tokens != null && <span>Input tokens {answer.usage.input_tokens}</span>}
        {answer.usage?.output_tokens != null && <span>Output tokens {answer.usage.output_tokens}</span>}
        {answer.generator && <span>{answer.generator.provider} · {answer.generator.model}</span>}
        <code>{answer.prompt_version}</code>
      </div>
      <Policies policy={answer.retrieval} />
      <div className="row"><button type="button" onClick={() => { void copy() }}>Copy answer</button>
        {copyStatus && <span role="status">{copyStatus}</span>}</div>
    </div>
  </section>
}
