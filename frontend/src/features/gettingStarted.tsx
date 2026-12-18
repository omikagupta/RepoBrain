import type { Identity } from '../api/contracts'
import type { ProjectDocuments } from '../api/projectDocuments'
import { projectGuidance, type GuidanceEntry } from '../api/projectGuidance'
import { pinnedLink } from '../api/validation'

export function DocumentLink({ snapshot, path, line, end }: {
  snapshot: Identity; path: string; line?: number; end?: number
}) {
  const range = line === undefined ? '' : '#L' + line + (end && end !== line ? '-L' + end : '')
  const url = 'https://github.com/' + snapshot.repository + '/blob/' + snapshot.commit_sha + '/' +
    path.split('/').map(encodeURIComponent).join('/') + range
  const href = pinnedLink(snapshot, path, line ?? null, end ?? line ?? null, url)
  return href ? <a href={href} target="_blank" rel="noopener noreferrer">
    <code>{path}{line ? ':' + line : ''}{end && end !== line ? '–' + end : ''}</code>
  </a> : <code>{path}</code>
}

function GuidanceList({ entries, snapshot }: { entries: GuidanceEntry[]; snapshot: Identity }) {
  return <ul className="learn-options">{entries.map(entry => <li key={entry.path + ':' + entry.heading}>
    <strong>{entry.title}</strong>
    {entry.excerpt && <blockquote className="guidance-excerpt">{entry.excerpt.text}</blockquote>}
    <p><DocumentLink snapshot={snapshot} path={entry.path} line={entry.excerpt?.start ?? entry.heading} end={entry.excerpt?.end} /></p>
    {entry.command && <p>Review the full example and its effects before copying or running anything. <DocumentLink
      snapshot={snapshot} path={entry.path} line={entry.command.start} end={entry.command.end} /></p>}
    {!entry.excerpt && !entry.command && <p>Open the documented section for its instructions.</p>}
  </li>)}</ul>
}

export function GettingStarted({ snapshot, documents }: { snapshot: Identity; documents?: ProjectDocuments }) {
  const guidance = projectGuidance(documents, snapshot.commit_sha)
  return <section className="panel pad stack" aria-labelledby="getting-started">
    <h2 id="getting-started" tabIndex={-1}>Getting Started</h2>
    {guidance ? <>
      <p>These excerpts come from the pinned documentation. RepoBrain has not run or tested the instructions.</p>
      <p>Additional instructions may be in files or links outside the retained documentation. Open the pinned documents to see the references in context.</p>
      <h3>Documented setup</h3>
      {guidance.setup.length ? <GuidanceList entries={guidance.setup} snapshot={snapshot} />
        : <p>Setup instructions were not established from the retained documentation.</p>}
      <h3>Documented contribution process</h3>
      {guidance.contribution.length ? <GuidanceList entries={guidance.contribution} snapshot={snapshot} />
        : <p>Contribution guidance was not established from the retained documentation.</p>}
      {guidance.truncated && <p>Showing up to six sections per group. Open the pinned documents for the rest.</p>}
      {guidance.documents.length > 0 && <details>
        <summary>Open full pinned documents</summary>
        <ul>{guidance.documents.map(path => <li key={path}><DocumentLink snapshot={snapshot} path={path} /></li>)}</ul>
      </details>}
    </> : <p role="status">Setup and contribution evidence is unavailable for this saved snapshot.</p>}
  </section>
}
