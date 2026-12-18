import { useEffect, useRef, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { cDialect } from '../api/browserAnalysis'
import { pages } from '../api/pages'
import { Busy, ErrorNotice } from '../ui'
import { sourceLanguageLabel } from './browserGuide'
import { fileRelationships, folderView, learnFileUrl, learnFolderUrl, learnListLimit, parentFolder } from './learnStructure'
import { sourceCitation } from './learningPath'

type Description = { path: string; line: number; text: string }

function PreviewList<T>({ items, label, render }: { items: T[]; label: string; render: (item: T) => ReactNode }) {
  return <>
    <ul className="learn-options">{items.slice(0, learnListLimit).map(render)}</ul>
    {items.length > learnListLimit && <details>
      <summary>Show {items.length - learnListLimit} more {label}</summary>
      <ul className="learn-options">{items.slice(learnListLimit).map(render)}</ul>
    </details>}
  </>
}

export function LearnStructure({ id, files, recommended, descriptions, documentLink }: {
  id: string
  files: string[]
  recommended: string[]
  descriptions: Map<string, Description>
  documentLink: (item: Description) => ReactNode
}) {
  const [params] = useSearchParams()
  const requestedFile = params.get('file') ?? ''
  const requestedFolder = params.get('folder') ?? ''
  const selected = files.includes(requestedFile) ? requestedFile : ''
  const view = folderView(files, selected ? parentFolder(selected) : requestedFolder, recommended)
  const unavailable = requestedFile && !selected ? 'file'
    : !selected && requestedFolder !== view.folder ? 'folder' : null
  const heading = useRef<HTMLHeadingElement>(null)
  const connectionHeading = useRef<HTMLHeadingElement>(null)
  const previous = useRef({ folder: view.folder, selected })
  useEffect(() => {
    const before = previous.current
    if (selected && (selected !== before.selected || view.folder !== before.folder)) connectionHeading.current?.focus()
    else if (view.folder !== before.folder || selected !== before.selected) heading.current?.focus()
    previous.current = { folder: view.folder, selected }
  }, [view.folder, selected])

  const graph = useQuery({
    queryKey: ['snapshot', id, 'learn-graph'],
    queryFn: ({ signal }) => pages.learnGraph(id, signal),
    enabled: !!selected,
  })
  const connections = selected && graph.data
    ? fileRelationships(files, selected, graph.data.nodes, graph.data.edges) : undefined
  const description = descriptions.get(view.folder)
  const toSource = (path: string, line = 1) => sourceCitation(id, { path, line }) + '&' +
    new URLSearchParams({ mode: 'learn', 'learn-file': selected })

  return <div className="learn-structure">
    <section className="panel pad stack" aria-labelledby="learn-structure-title">
      <h2 id="learn-structure-title" tabIndex={-1}>Repository structure</h2>
      {unavailable && <p className="notice" role="status">The requested {unavailable} is unavailable in this saved snapshot. Choose from the retained files and folders below.</p>}
      <p>Browse the folders and files retained at this commit. The rest of the repository may contain other files.</p>
      {view.folder && <nav className="row" aria-label="Folder navigation">
        <Link to={learnFolderUrl(id, '')}>Repository root</Link>
        {parentFolder(view.folder) && <Link to={learnFolderUrl(id, parentFolder(view.folder))}>Parent folder</Link>}
      </nav>}
      <h3 ref={heading} tabIndex={-1}>{view.folder || 'Repository root'}</h3>
      <p className="muted">{view.retained} saved {view.retained === 1 ? 'file' : 'files'}{view.languages.length ? ' · ' + view.languages.join(', ') : ''}</p>
      {description ? <p><strong>README description</strong> {description.text} · {documentLink(description)}</p>
        : view.folder && <p>No matching folder description in the saved README.</p>}
      {view.children.length > 0 && <>
        <h4>Folders</h4>
        <PreviewList items={view.children} label="folders" render={child => <li key={child.path}>
          <Link to={learnFolderUrl(id, child.path)}><code>{child.path.split('/').at(-1)}/</code></Link>
          <span className="muted">{child.count} {child.count === 1 ? 'file' : 'files'} · {child.languages.join(', ')}</span>
        </li>} />
      </>}
      {view.direct.length > 0 && <>
        <h4>Files in this folder</h4>
        <PreviewList items={view.direct} label="files" render={file => <li key={file}>
          <Link to={learnFileUrl(id, file)} aria-current={selected === file ? 'true' : undefined}>
            <code>{file.split('/').at(-1)}</code>
          </Link>
          <span className="muted">{sourceLanguageLabel(file)}{recommended.includes(file) ? ' · Suggested reading' : ''}</span>
        </li>} />
      </>}
      {!view.retained && <p>No source files were retained for this snapshot.</p>}
    </section>
    <section className="panel pad stack" aria-labelledby="learn-connections-title">
      <h2 id="learn-connections-title" ref={connectionHeading} tabIndex={-1}>How files connect</h2>
      <p>Connections come from imports, includes and declarations in saved source. Runtime behavior and connections involving missing files need separate evidence.</p>
      {!selected ? <p>Choose a file in the folder explorer to see its source evidence.</p> : <>
        <p><strong>Selected file</strong> <code>{selected}</code></p>
        <Link className="button quiet self-start" to={toSource(selected)}>Read this file in Source Explorer</Link>
        {graph.isPending && <Busy>Loading saved connections</Busy>}
        {graph.isError && <ErrorNotice error={graph.error} />}
        {connections && <>
          {connections.importCount > 0 && <>
            <h3>Connections to saved files</h3>
            <ul className="learn-options">{connections.imports.map(({ id: edge, direction, source, target, line }) => {
              const other = direction === 'outgoing' ? target.path : source.path
              const relation = cDialect(source.path) ? 'include' : 'import'
              return <li key={edge}>
                <span>{direction === 'outgoing' ? 'This file ' + relation + 's' : 'This file is ' + (relation === 'include' ? 'included' : 'imported') + ' by'}{' '}
                  <Link to={learnFileUrl(id, other)}><code>{other}</code></Link>.</span>
                <Link to={toSource(source.path, line)}>Read the {relation} statement <code>{source.path}:{line}</code></Link>
              </li>
            })}</ul>
            {connections.importCount > connections.imports.length && <p>Showing {connections.imports.length} of {connections.importCount} saved cross-file matches. Use Analyse to explore more.</p>}
          </>}
          {connections.definitionCount > 0 && <>
            <h3>Definitions in this file</h3>
            <ul className="learn-options">{connections.definitions.map(node => <li key={node.id}>
              <Link to={toSource(node.path, node.start_line!)}><code>{node.qualified_name}</code> · line {node.start_line}</Link>
            </li>)}</ul>
            {connections.definitionCount > connections.definitions.length && <p>Showing {connections.definitions.length} of {connections.definitionCount} saved definitions.</p>}
          </>}
          {!connections.importCount && <p>RepoBrain could not establish a supported connection to another saved file. You can still read this file or pick another.</p>}
          {connections.module && <Link className="button quiet self-start" to={'/snapshots/' + id + '/graph?' +
            new URLSearchParams({ file: selected, node: connections.module.id })}>Explore this file in Analyse graph</Link>}
        </>}
      </>}
    </section>
  </div>
}
