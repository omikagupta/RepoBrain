import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation } from 'react-router-dom'
import { browserRoadmapProgress, type RoadmapIdentity } from '../api/browserStorage'
import type { GraphEdge, GraphNode } from '../api/contracts'
import { pages } from '../api/pages'
import { Busy } from '../ui'
import { fileRelationships, learnFileUrl } from './learnStructure'
import { sourceCitation } from './learningPath'

export function learningSteps(id: string, here: string, documented: boolean, files: string[],
  reading: { path: string; line: number }[], graph?: { nodes: GraphNode[]; edges: GraphEdge[] }) {
  const steps = []
  if (documented) steps.push({ id: 'purpose', objective: 'Read the documented project purpose',
    why: 'Start with what the author says this project does.', href: here + '#learn-project' })
  if (files.length) steps.push({ id: 'structure', objective: 'Explore the saved folders and languages',
    why: 'See which parts of the repository are available to read.', href: here + '#learn-structure-title' })
  for (const file of reading.slice(0, 3)) steps.push({ id: 'read:' + file.path + ':' + file.line,
    objective: 'Read ' + file.path, why: 'Open a suggested starting point in the pinned source.',
    href: sourceCitation(id, file) + '&mode=learn&' + new URLSearchParams({ 'learn-file': file.path }) })
  const connection = graph && [...new Set([...reading.map(file => file.path), ...files])].find(path =>
    fileRelationships(files, path, graph.nodes, graph.edges).importCount > 0)
  if (connection) steps.push({ id: 'connection:' + connection, objective: 'Follow a saved cross-file connection',
    why: 'Compare an import or include statement with the retained file it links to.', href: learnFileUrl(id, connection) })
  steps.push({ id: 'review', objective: 'Review what is known and what is missing',
    why: 'Separate source observations from questions that require more evidence.', href: here + '#learn-evidence-limits' })
  return { steps, connection: !!connection }
}

export function BrowserRoadmap({ identity, documented, files, reading }: {
  identity: RoadmapIdentity; documented: boolean; files: string[]; reading: { path: string; line: number }[]
}) {
  const id = identity.snapshotId
  const { pathname, search } = useLocation()
  const cache = useQueryClient()
  const graph = useQuery({
    queryKey: ['snapshot', id, 'learn-graph'],
    queryFn: ({ signal }) => pages.learnGraph(id, signal),
  })
  const { steps, connection } = learningSteps(id, pathname + search, documented, files, reading, graph.data)
  const stepIds = steps.map(step => step.id)
  const queryKey = ['snapshot', id, 'roadmap-progress', ...stepIds]
  const progress = useQuery({
    queryKey, enabled: !graph.isPending, retry: false,
    queryFn: () => browserRoadmapProgress(identity, stepIds),
  })
  const update = useMutation({
    mutationFn: (change: Parameters<typeof browserRoadmapProgress>[2]) => browserRoadmapProgress(identity, stepIds, change),
    onSuccess: completed => cache.setQueryData(queryKey, completed),
  })
  const completed = progress.data ?? []
  const next = steps.find(step => !completed.includes(step.id))
  const saving = graph.isPending || progress.isPending || update.isPending
  return <section className="panel pad stack learn-roadmap" aria-labelledby="roadmap-title">
    <h2 id="roadmap-title">Learning roadmap</h2>
    <p>Progress is saved in this browser. Mark steps when you have finished reading or exploring them.</p>
    {graph.isPending || progress.isPending ? <Busy>Opening the learning roadmap</Busy> : <>
      <p role="status">{completed.length} of {steps.length} steps marked complete.</p>
      {progress.isError && <p role="alert">Saved progress could not be opened. <button type="button" onClick={() => { void progress.refetch() }}>Retry opening progress</button></p>}
      {update.isError && <p role="alert">Progress could not be saved. Try the action again.</p>}
      <div className="row">
        {next ? <Link className="button primary" to={next.href}>Resume learning</Link> : <p>All steps are marked complete.</p>}
        <button type="button" disabled={saving || progress.isError} onClick={() => {
          if (window.confirm('Reset learning progress for this snapshot?')) update.mutate('reset')
        }}>Reset progress</button>
      </div>
      <ol className="learn-options">{steps.map(step => <li key={step.id}>
        <label className="row"><input type="checkbox" checked={completed.includes(step.id)}
          aria-label={'Mark complete: ' + step.objective}
          disabled={progress.isError} aria-disabled={update.isPending || undefined}
          onChange={event => {
            if (!saving) update.mutate({ step: step.id, completed: event.target.checked })
          }} />
          Mark complete
        </label>
        <Link to={step.href}>{step.objective}</Link>
        <p className="muted">{step.why}</p>
      </li>)}</ol>
      {!documented && <p>Available documentation did not establish a project purpose.</p>}
      {!connection && <p>{graph.isError ? 'Saved connections could not be loaded.' : 'No supported cross-file connection was established in the retained source.'}</p>}
    </>}
  </section>
}
