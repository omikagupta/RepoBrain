import { useId, useLayoutEffect, useRef, useState } from 'react'
import { hosted } from './auth'
import { publicDemo } from '../api/pages'
import type { FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleStop, FileCode2, Search, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import { sourceCitation } from './learningPath'
import type { Answer, Mode, SearchResponse } from '../api/contracts'
import { Busy, Empty, ErrorNotice, EvidencePanel, Heading, ModeSelect, Policies, ProvenancePanel, modes } from '../ui'

interface ConversationContext { readonly questions: readonly string[]; readonly reference: string | null }
type AnswerCitation = Answer['citations'][number]
interface Submission { text: string; mode: Mode; limit: number; sequence: number; context?: ConversationContext }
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
  function submit(text: string, mode: Mode, limit = 10, context?: ConversationContext) {
    if (running || !text.trim() || text.includes('\0')) return false
    setSequence(sequence + 1)
    setSubmission({ text: text.trim(), mode, limit, sequence, context })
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

export function SearchPage({ id }: { id: string }) {
  const [text, setText] = useState('')
  const [mode, setMode] = useState<Mode>(hosted || publicDemo ? 'lexical' : 'hybrid')
  const [limit, setLimit] = useState('10')
  const [selection, setSelection] = useState<string | null>(null)
  const request = useSubmission<SearchResponse>(id, 'search', (input, signal) => api.search(id, input.mode, input.text, input.limit, signal))
  const results = request.result.data
  const hit = results?.results.find((item) => item.chunk_id === selection) ?? results?.results[0]
  const submittedMode = modes.find((entry) => entry.id === request.submission?.mode)
  return <div className="page-stack">
    <Heading eyebrow="Retrieval" title="Code search">{publicDemo ? 'Search the exported Python source with browser-side lexical matching.' : 'Find source evidence in this snapshot using one of the available retrieval modes.'}</Heading>
    <form className="panel pad stack" onSubmit={(e: FormEvent) => {
      e.preventDefault()
      if (Number(limit) >= 1 && Number(limit) <= 30 && request.submit(text, mode, Number(limit))) setSelection(null)
    }}>
      <label className="field">Search query<input placeholder="Search a symbol, concept, or code token" required maxLength={mode === 'vector' ? 512 : 256} value={text} onChange={(event) => setText(event.target.value)} /></label>
      <div className="form-row">{publicDemo
        ? <p>All query tokens must match within one source excerpt. Vector, hybrid, graph-enhanced retrieval and AI answers are unavailable in this demo.</p>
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
      </article></div>}
    </section>}
  </div>
}

export function AnswerPage({ id }: { id: string }) {
  const [conversation, setConversation] = useState(0)
  return <Conversation key={id + '/' + conversation} id={id} clear={() => setConversation(conversation + 1)} />
}

function Conversation({ id, clear }: { id: string; clear: () => void }) {
  const [text, setText] = useState('')
  const [mode, setMode] = useState<Mode>('graph-enhanced')
  const [citation, setCitation] = useState<AnswerCitation | null>(null)
  const [reference, setReference] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [history, setHistory] = useState<Answer[]>([])
  const transcript = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const nearBottom = useRef(true)
  const request = useSubmission<Answer>(id, 'answer', (input, signal) => input.context?.questions.length
    ? api.followUp(id, input.text, input.mode, [...input.context.questions], input.context.reference, signal)
    : api.answer(id, input.text, input.mode, signal))
  const answer = request.result.data
  const latest = request.submission ?? request.cancelledSubmission

  useLayoutEffect(() => {
    const el = transcript.current
    if (el && nearBottom.current) el.scrollTop = el.scrollHeight
  }, [history, latest, answer, request.running, request.result.isError])

  function send() {
    if (editing && !latest) return
    const previous = !editing && answer ? [...history, answer].slice(-8) : history
    const questions = editing ? latest?.context?.questions ?? [] : previous.slice(-3).map((turn) => turn.question)
    if (!request.submit(text, mode, undefined, { questions, reference })) return
    setHistory(previous)
    setReference(null)
    setEditing(false)
    setText('')
  }

  function repeat() {
    if (latest) request.submit(latest.text, latest.mode, latest.limit, latest.context)
  }

  function inspect(item: AnswerCitation) {
    setCitation(item)
    setReference(item.path.slice(0, 256))
  }

  return <div className="page-stack">
    <Heading eyebrow="Evidence-grounded generation" title="AI answers">Ask a question about this repository and inspect the source behind each claim.</Heading>
    <button type="button" className="self-start" onClick={() => {
      if ((latest || history.length || text.trim()) && !window.confirm('Clear this conversation?')) return
      request.cancel()
      clear()
    }}>New conversation</button>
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
          {request.running && <Busy>Generating an answer from pinned source evidence</Busy>}
          {request.cancelled && <Empty>Browser request cancelled. Upstream computation or billing may continue.</Empty>}
          {request.result.isError && <ErrorNotice error={request.result.error} />}
          {latest && !request.running && !editing && <div className="row">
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
        {answer && !editing && <div className="row" aria-label="Suggested follow-up questions">
          {['How does it work?', 'What depends on it?', 'What should I read next?'].map((question) =>
            <button type="button" key={question} onClick={() => { setText(question); composer.current?.focus() }}>{question}</button>)}
        </div>}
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
        </form>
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
