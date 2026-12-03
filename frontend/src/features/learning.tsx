import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../api/client'
import { Busy, Empty, ErrorNotice, Heading } from '../ui'
import { learningPath, sourceCitation } from './learningPath'
import { hosted } from './auth'
import { useLearningProgress } from './learningProgress'
import { graphFile } from './workspaceLinks'

const levels = ['beginner', 'intermediate', 'advanced'] as const

export function Learning({ id, canGenerate }: { id: string; canGenerate: boolean }) {
  const [params, setParams] = useSearchParams()
  const { progress, save } = useLearningProgress(id)
  const state = progress.data
  const level = levels.find((item) => item === params.get('level')) ?? state?.difficulty ?? 'beginner'
  const query = useQuery({
    queryKey: ['snapshot', id, 'understanding'],
    queryFn: ({ signal }) => api.understanding(id, signal),
  })
  const lessons = query.data ? learningPath(query.data) : []
  const index = Math.max(0, lessons.findIndex((lesson) => lesson.id === (params.get('lesson') ?? state?.lesson)))
  const lesson = lessons[index]
  const toLesson = (lessonId: string) => '?' + new URLSearchParams({ lesson: lessonId, level })
  const visit = (lessonId: typeof lessons[number]['id'], difficulty = level) => {
    if (state) save.mutate({ action: 'visit', lesson: lessonId, difficulty })
  }
  const evidence = lesson?.evidence.slice(0, level === 'beginner' ? 3 : level === 'intermediate' ? 8 : undefined)
  const modules = [...new Set(evidence?.flatMap((entry) => entry.modules ?? []))]
  return <div className="page-stack">
    <Heading eyebrow="Snapshot" title="Learning">Follow a guided reading path through the stored Python evidence.</Heading>
    {query.isPending && <Busy>Loading learning evidence</Busy>}
    {query.isError && <>
      <ErrorNotice error={query.error} />
      <p>Learning requires a prepared Python dependency graph. Check analysis readiness in the snapshot overview.</p>
    </>}
    {query.data?.file_count === 0 && <Empty>This snapshot has no stored Python files to study.</Empty>}
    {progress.isError && <ErrorNotice error={progress.error} />}
    {save.isError && <ErrorNotice error={save.error} />}
    {state && <section className="panel pad stack" aria-label="Learning progress">
      <h2>Learning progress</h2>
      <progress aria-label="Lessons completed" value={state.completed.length} max={7} />
      <p>{state.completed.length} of 7 complete · {Math.round(state.completed.length / 7 * 100)}%</p>
      <div className="row">
        <Link className="button quiet" to={'?' + new URLSearchParams({ lesson: state.lesson, level: state.difficulty })}>Resume Learning</Link>
        <button type="button" disabled={save.isPending} onClick={() => {
          if (window.confirm('Reset lesson completion and your reading position? Source bookmarks will be kept.')) {
            save.mutate({ action: 'reset' }, { onSuccess: () => setParams({}) })
          }
        }}>Reset progress</button>
      </div>
      <h3>Source bookmarks</h3>
      {state.bookmarks.length ? <ul>{state.bookmarks.map((mark) => <li key={JSON.stringify(mark)}>
        <Link className="commit-link" to={sourceCitation(id, mark)}><code>{mark.path}:{mark.line}</code></Link>{' '}
        <button type="button" disabled={save.isPending} aria-label={`Remove bookmark ${mark.path}:${mark.line}`}
          onClick={() => save.mutate({ action: 'remove', ...mark })}>Remove</button>
      </li>)}</ul> : <Empty>Bookmark a line in Source Explorer to save it here.</Empty>}
    </section>}
    {lesson && query.data && query.data.file_count > 0 && <div className="graph-layout">
      <nav className="panel pad stack" aria-label="Lessons">
        <h2>Reading path</h2>
        <ol className="stack">{lessons.map((item) => <li key={item.id}>
          <Link className="commit-link" to={toLesson(item.id)} onClick={() => visit(item.id)} aria-current={item.id === lesson.id ? 'step' : undefined}>{item.title}</Link>
          {state?.completed.includes(item.id) && <small> · Complete</small>}
        </li>)}</ol>
      </nav>
      <section className="panel pad stack" aria-label={lesson.title}>
        <label className="field">Learning level
          <select value={level} onChange={(event) => {
            const difficulty = levels.find((item) => item === event.target.value)
            if (difficulty) {
              setParams({ lesson: lesson.id, level: difficulty })
              visit(lesson.id, difficulty)
            }
          }}>
            <option value="beginner">Beginner · First reading links</option>
            <option value="intermediate">Intermediate · Broader source sample</option>
            <option value="advanced">Advanced · Full available sample</option>
          </select>
        </label>
        <h2>{lesson.title}</h2>
        {state && <button type="button" className="button quiet self-start" disabled={save.isPending}
          onClick={() => save.mutate({ action: state.completed.includes(lesson.id) ? 'incomplete' : 'complete', lesson: lesson.id, difficulty: level })}>
          {state.completed.includes(lesson.id) ? 'Mark incomplete' : 'Mark complete'}
        </button>}
        <p><strong>Learning objective.</strong> {lesson.objective}</p>
        <p><strong>{lesson.inference ? 'Inference' : 'Observation'}.</strong> {lesson.explanation}</p>
        {level === 'advanced' && <p>Compare the cited excerpt with the surrounding file and check the graph before generalizing from this sample.</p>}
        {evidence?.length ? <>
          <h3>Source reading order</h3>
          <ol>{evidence.map((entry, position) => <li key={position}>
            {entry.symbol ? <><code>{entry.symbol}</code> · </> : null}{entry.text}{' '}
            <Link className="commit-link" to={sourceCitation(id, entry)}><code>{entry.path}:{entry.line}</code></Link>
            {' · '}<Link to={graphFile(id, entry.path)}>Find file nodes</Link>
          </li>)}</ol>
          {evidence.length < lesson.evidence.length && <p>Showing {evidence.length} of {lesson.evidence.length} available references. Choose a higher level for more.</p>}
        </> : <Empty>No source evidence was available for this lesson.</Empty>}
        {modules.length > 0 && <p><strong>Related modules and symbols.</strong> {modules.join(', ')}</p>}
        {!hosted && !query.data.source_digest && !canGenerate && <p>AI generation is unavailable. You can continue with this static lesson.</p>}
        {canGenerate && !hosted && !query.data.source_digest && <GeneratedLesson key={lesson.id + '/' + level}
          id={id} unit={lesson.id} difficulty={level} />}
        <nav className="row" aria-label="Lesson navigation">
          {index > 0 && <Link className="button quiet" to={toLesson(lessons[index - 1].id)} onClick={() => visit(lessons[index - 1].id)}>Previous lesson</Link>}
          {index + 1 < lessons.length && <Link className="button quiet" to={toLesson(lessons[index + 1].id)} onClick={() => visit(lessons[index + 1].id)}>Next lesson</Link>}
        </nav>
      </section>
    </div>}
  </div>
}

const sections = [
  'Concept and purpose', 'How it works', 'Module connections', 'Code walkthrough', 'Next reading',
]

function GeneratedLesson({ id, unit, difficulty }: { id: string; unit: string; difficulty: typeof levels[number] }) {
  const generation = useMutation({ mutationFn: () => api.generateLesson(id, unit, difficulty) })
  const result = generation.data
  const citations = (ids: string[]) => ids.map((citationId) => {
    const item = result?.citations.find((citation) => citation.citation_id === citationId)
    return item && <Link key={citationId} className="commit-link"
      to={sourceCitation(id, { path: item.path, line: item.start_line })}>
      <code>{item.path}:{item.start_line}–{item.end_line}</code>{' '}
    </Link>
  })
  return <section className="stack" aria-label="Generated lesson">
    <h3>AI lesson</h3>
    <p>Generation sends selected public source excerpts to the configured provider. Check the citations for support.</p>
    <button className="button primary self-start" type="button" disabled={generation.isPending}
      onClick={() => { if (!generation.isPending) generation.mutate() }}>
      {generation.isError ? 'Retry lesson' : 'Generate Lesson'}
    </button>
    {generation.isPending && <Busy>Generating cited lesson</Busy>}
    {generation.isError && <ErrorNotice error={generation.error} />}
    {result && <p>AI-generated lesson. Citation references are validated against source. Review the source to assess each claim.</p>}
    {result?.status === 'insufficient_evidence' && <Empty>Insufficient evidence for a generated lesson.</Empty>}
    {result && <p>AI-generated lesson. Citation references are validated against source. Review the source to assess each claim.</p>}
    {result?.status === 'answered' && <div className="stack">
      {result.claims.slice(0, 5).map((claim, index) => <div key={index}>
        <h4>{sections[index]}</h4>
        <p><strong>{claim.kind === 'observation' ? 'Observation' : 'Inference'}.</strong> {claim.text}</p>
        {citations(claim.citations)}
      </div>)}
      <h4>Practice questions</h4>
      <ol>{result.claims.slice(5, 8).map((claim, index) => <li key={index}>
        {claim.text} {citations(claim.citations)}
      </li>)}</ol>
      <h4>Interview questions</h4>
      {result.claims.slice(8).map((claim, index) => {
        const [question, answer] = claim.text.split(' || ')
        return <details key={index}><summary>{question} · Reveal answer</summary>
          <p><strong>{claim.kind === 'observation' ? 'Observation' : 'Inference'}.</strong> {answer}</p>
          {citations(claim.citations)}
        </details>
      })}
    </div>}
    {!!result?.limitations.length && <><h4>Unknowns and limitations</h4>
      <ul>{result.limitations.map((item, index) => <li key={index}>{item}</li>)}</ul></>}
  </section>
}
