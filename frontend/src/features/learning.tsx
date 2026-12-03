import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../api/client'
import { Busy, Empty, ErrorNotice, Heading } from '../ui'
import { learningPath, sourceCitation } from './learningPath'

const levels = ['beginner', 'intermediate', 'advanced'] as const

export function Learning({ id }: { id: string }) {
  const [params, setParams] = useSearchParams()
  const level = levels.find((item) => item === params.get('level')) ?? 'beginner'
  const query = useQuery({
    queryKey: ['snapshot', id, 'understanding'],
    queryFn: ({ signal }) => api.understanding(id, signal),
  })
  const lessons = query.data ? learningPath(query.data) : []
  const index = Math.max(0, lessons.findIndex((lesson) => lesson.id === params.get('lesson')))
  const lesson = lessons[index]
  const toLesson = (lessonId: string) => '?' + new URLSearchParams({ lesson: lessonId, level })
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
    {lesson && query.data && query.data.file_count > 0 && <div className="graph-layout">
      <nav className="panel pad stack" aria-label="Lessons">
        <h2>Reading path</h2>
        <ol className="stack">{lessons.map((item) => <li key={item.id}>
          <Link className="commit-link" to={toLesson(item.id)} aria-current={item.id === lesson.id ? 'step' : undefined}>{item.title}</Link>
        </li>)}</ol>
      </nav>
      <section className="panel pad stack" aria-label={lesson.title}>
        <label className="field">Learning level
          <select value={level} onChange={(event) => setParams({ lesson: lesson.id, level: event.target.value })}>
            <option value="beginner">Beginner · First reading links</option>
            <option value="intermediate">Intermediate · Broader source sample</option>
            <option value="advanced">Advanced · Full available sample</option>
          </select>
        </label>
        <h2>{lesson.title}</h2>
        <p><strong>Learning objective.</strong> {lesson.objective}</p>
        <p><strong>{lesson.inference ? 'Inference' : 'Observation'}.</strong> {lesson.explanation}</p>
        {level === 'advanced' && <p>Compare the cited excerpt with the surrounding file and check the graph before generalizing from this sample.</p>}
        {evidence?.length ? <>
          <h3>Source reading order</h3>
          <ol>{evidence.map((entry, position) => <li key={position}>
            {entry.symbol ? <><code>{entry.symbol}</code> · </> : null}{entry.text}{' '}
            <Link className="commit-link" to={sourceCitation(id, entry)}><code>{entry.path}:{entry.line}</code></Link>
          </li>)}</ol>
          {evidence.length < lesson.evidence.length && <p>Showing {evidence.length} of {lesson.evidence.length} available references. Choose a higher level for more.</p>}
        </> : <Empty>No source evidence was available for this lesson.</Empty>}
        {modules.length > 0 && <p><strong>Related modules and symbols.</strong> {modules.join(', ')}</p>}
        <nav className="row" aria-label="Lesson navigation">
          {index > 0 && <Link className="button quiet" to={toLesson(lessons[index - 1].id)}>Previous lesson</Link>}
          {index + 1 < lessons.length && <Link className="button quiet" to={toLesson(lessons[index + 1].id)}>Next lesson</Link>}
        </nav>
      </section>
    </div>}
  </div>
}
