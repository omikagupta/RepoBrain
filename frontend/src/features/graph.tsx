import cytoscape from 'cytoscape'
import type { Core, ElementDefinition, LayoutOptions } from 'cytoscape'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { Focus, Layers3, Minus, Network, Plus, RotateCcw, Search } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../api/client'
import { importedSnapshot, publicDemo } from '../api/pages'
import type { Direction, GraphEdge, GraphNode, Identity, NodeKind, Relationship } from '../api/contracts'
import { uuidPattern } from '../api/validation'
import { Busy, Empty, ErrorNotice, EvidencePanel, Heading } from '../ui'
import { connections, PATH_HOPS, shortestPath, studioNeighborhood } from './graphStudio'
import { sourceCitation } from './learningPath'
import { questionDraft } from './workspaceLinks'
import { downloadGraph, graphJson, graphPng, graphSvg, palette } from './graphExport'

const kinds: NodeKind[] = ['module', 'class', 'function', 'method']
const relationships: Relationship[] = ['CONTAINS', 'IMPORTS', 'IMPORTS_SYMBOL']
const directions: Direction[] = ['both', 'incoming', 'outgoing']
type Layout = 'auto' | 'hierarchical' | 'network'
const layouts: Layout[] = ['auto', 'hierarchical', 'network']

function neighborhoodLayout(count: number, center: string, mode: Layout): LayoutOptions {
  if (mode === 'hierarchical' || (mode === 'auto' && count <= 10)) {
    return { name: 'breadthfirst', directed: true, padding: 55, spacingFactor: 1.45, animate: false }
  }
  return {
    name: 'concentric', padding: 55, minNodeSpacing: 34, animate: false,
    concentric: (node) => node.id() === center ? 5 : Math.min(3, node.degree()),
    levelWidth: () => 1,
  }
}

function Canvas({ nodes, edges, center, nodeHighlights, edgeHighlights, onSelect, mode, snapshot, truncation, parameters }: {
  nodes: GraphNode[]; edges: GraphEdge[]; center: string; nodeHighlights: string[]; edgeHighlights: string[]; onSelect: (id: string) => void
  mode: Layout; snapshot: Identity; truncation: { neighborhood: boolean; rendering: boolean; pathSearch: boolean }
  parameters: Parameters<typeof graphJson>[0]['parameters']
}) {
  const host = useRef<HTMLDivElement>(null)
  const instance = useRef<Core | null>(null)
  const selection = useRef(onSelect)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState(false)
  useEffect(() => { selection.current = onSelect }, [onSelect])
  const neighbors = useMemo(() => new Set(edges.flatMap((edge) =>
    edge.source_id === center ? [edge.target_id] : edge.target_id === center ? [edge.source_id] : [],
  )), [edges, center])
  const elements = useMemo<ElementDefinition[]>(() => [
    ...nodes.map((node) => ({ data: { id: node.id, label: nodes.length > 10 && node.id !== center ? node.qualified_name.split('.').at(-1) : node.qualified_name, color: palette[node.kind] },
      classes: [node.kind, node.id === center ? 'center' : neighbors.has(node.id) ? 'neighbor' : '',
        nodeHighlights.includes(node.id) ? 'highlight' : ''].join(' ') })),
    ...edges.map((edge) => ({ data: { id: edge.id, source: edge.source_id, target: edge.target_id, label: edge.relationship },
      classes: [edge.relationship, edgeHighlights.includes(edge.id) ? 'highlight' : '',
        edge.source_id === center || edge.target_id === center ? 'incident' : ''].join(' ') })),
  ], [nodes, edges, center, neighbors, nodeHighlights, edgeHighlights])
  function layout() {
    instance.current?.layout(neighborhoodLayout(nodes.length, center, mode)).run()
  }
  function zoom(factor: number) {
    const cy = instance.current
    if (cy) cy.zoom({ level: cy.zoom() * factor, renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } })
  }
  useEffect(() => {
    if (!host.current) return
    const cy = cytoscape({
      container: host.current, elements, minZoom: 0.15, maxZoom: 3,
      layout: neighborhoodLayout(nodes.length, center, mode),
      style: [
        { selector: 'node', style: { label: 'data(label)', 'background-color': 'data(color)', shape: 'round-rectangle',
          width: 38, height: 28, 'font-size': 12, color: '#292824',
          'text-valign': 'bottom', 'text-margin-y': 7, 'text-wrap': 'wrap', 'text-max-width': '130px' } },
        { selector: 'edge', style: { width: 1.5, 'line-color': '#8C806D', 'target-arrow-color': '#8C806D',
          'target-arrow-shape': 'triangle', 'curve-style': 'bezier' } },
        { selector: 'node.class', style: { shape: 'diamond' } },
        { selector: 'node.function', style: { shape: 'ellipse' } },
        { selector: 'node.method', style: { shape: 'hexagon' } },
        { selector: 'edge.IMPORTS', style: { 'line-style': 'dashed' } },
        { selector: 'edge.IMPORTS_SYMBOL', style: { 'line-style': 'dotted' } },
        { selector: 'node.neighbor', style: { 'border-color': '#8C806D', 'border-width': 2 } },
        { selector: 'edge.incident', style: { width: 2.5 } },
        { selector: 'node.center, node.highlight', style: { 'border-color': '#B97E59', 'border-width': 3 } },
        { selector: 'edge.highlight', style: { 'line-color': '#B97E59', 'target-arrow-color': '#B97E59', width: 3 } },
      ],
    })
    instance.current = cy
    const canvas = host.current
    const themeHost = canvas.closest('.shell')
    const syncTheme = () => {
      const theme = getComputedStyle(canvas)
      cy.style().selector('node').style({
        color: theme.getPropertyValue('--text').trim(),
        'text-outline-color': theme.getPropertyValue('--code').trim(),
        'text-outline-width': 1,
      }).update()
    }
    syncTheme()
    const themeObserver = new MutationObserver(syncTheme)
    if (themeHost) themeObserver.observe(themeHost, { attributes: true, attributeFilter: ['data-theme'] })
    cy.on('tap', 'node', (event) => selection.current(event.target.id()))
    const resize = new ResizeObserver(() => cy.resize())
    resize.observe(host.current)
    return () => { resize.disconnect(); themeObserver.disconnect(); cy.destroy(); instance.current = null }
  }, [elements, nodes.length, center, mode])
  async function exportView(format: 'json' | 'svg' | 'png') {
    const cy = instance.current
    if (!cy || exporting) return
    setExporting(true)
    setExportError(false)
    const view = { snapshot, nodes, edges, truncation, parameters }
    try {
      if (format === 'json') {
        downloadGraph(new Blob([graphJson(view)], { type: 'application/json' }), format)
        return
      }
      const positions = new Map(cy.nodes().map((node) => [node.id(), node.position()] as const))
      const svg = graphSvg(view, positions, new Set(edgeHighlights))
      downloadGraph(format === 'png' ? await graphPng(svg) : new Blob([svg], { type: 'image/svg+xml' }), format)
    } catch {
      setExportError(true)
    } finally {
      setExporting(false)
    }
  }
  return <><div className="canvas-tools" aria-label="Graph viewport controls">
    <button type="button" aria-label="Zoom in" onClick={() => zoom(1.25)}><Plus size={16} /></button>
    <button type="button" aria-label="Zoom out" onClick={() => zoom(0.8)}><Minus size={16} /></button>
    <button type="button" onClick={() => instance.current?.fit(undefined, 42)}><Focus size={16} /> Fit</button>
    <button type="button" onClick={layout}><RotateCcw size={15} /> Reset view</button>
  </div><div className="graph-canvas" ref={host} aria-hidden="true" />
    {!publicDemo && <div className="pad row" aria-label="Export bounded graph view">
      {(['json', 'svg', 'png'] as const).map((format) => <button key={format} type="button"
        disabled={exporting} onClick={() => { void exportView(format) }}>Export {format.toUpperCase()}</button>)}
      {exportError && <p role="alert">Could not export this graph view.</p>}
    </div>}
  </>
}

const emptyNodes: GraphNode[] = []
const emptyEdges: GraphEdge[] = []
export function GraphPage({ id, canDraft = false }: { id: string; canDraft?: boolean }) {
  const [params, setParams] = useSearchParams()
  const center = params.get('node') ?? ''
  const depth = params.get('depth') === '2' ? 2 : 1
  const collapsed = params.get('depth') === '0'
  const highlights = useMemo(() => ({
    nodes: params.getAll('highlight-node').filter((item) => uuidPattern.test(item)).slice(0, 3),
    edges: params.getAll('highlight-edge').filter((item) => uuidPattern.test(item)).slice(0, 2),
  }), [params])
  const direction = directions.find((item) => item === params.get('direction')) ?? 'both'
  const available = importedSnapshot(id)?.analysis.summary.supported_relationships ?? relationships
  const relationship = available.find((item) => item === params.get('relationship')) ?? ''
  const mode = layouts.find((item) => item === params.get('layout')) ?? 'auto'
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  const [kind, setKind] = useState<NodeKind | ''>('')
  const [name, setName] = useState('')
  const [path, setPath] = useState(() => (params.get('file') ?? '').slice(0, 1024))
  const [filter, setFilter] = useState({ kind, name, path })
  const [cursors, setCursors] = useState<(string | null)[]>([null])
  const [inspect, setInspect] = useState(false)
  const cursor = cursors[cursors.length - 1]
  const ready = useQuery({ queryKey: ['snapshot', id, 'readiness'], queryFn: ({ signal }) => api.readiness(id, signal) })
  const nodes = useQuery({
    queryKey: ['snapshot', id, 'nodes', filter, cursor],
    queryFn: ({ signal }) => api.nodes(id, { ...filter, cursor }, signal),
    enabled: !!ready.data?.graph_analyzed,
  })
  const query = useQuery({
    queryKey: ['snapshot', id, 'neighborhood', center, direction, depth, relationship],
    queryFn: ({ signal }) => api.neighborhood(id, center, direction, depth, relationship ? [relationship] : [], signal),
    enabled: uuidPattern.test(center) && !!ready.data?.graph_analyzed,
  })
  const pathNodes = useQueries({
    queries: highlights.nodes.filter((node) => node !== center).map((node) => ({
      queryKey: ['snapshot', id, 'provenance-neighborhood', node],
      queryFn: ({ signal }: { signal: AbortSignal }) => api.neighborhood(id, node, 'outgoing', 1, [], signal),
      enabled: !collapsed && !!ready.data?.graph_analyzed,
    })),
    combine: (results) => ({
      nodes: results.flatMap((item) => item.data?.nodes ?? []),
      edges: results.flatMap((item) => item.data?.edges ?? []),
    }),
  })
  const pathQuery = useQuery({
    queryKey: ['snapshot', id, 'directed-path', from, relationship],
    queryFn: ({ signal }) => api.neighborhood(id, from, 'outgoing', PATH_HOPS, relationship ? [relationship] : [], signal),
    enabled: !publicDemo && !!ready.data?.graph_analyzed && uuidPattern.test(from) &&
      uuidPattern.test(to) && from !== to,
  })
  const routeData = pathQuery.data
  const routeEdges = useMemo(() => routeData && uuidPattern.test(to) && to !== from
    ? shortestPath(routeData.edges, from, to) : null, [routeData, from, to])
  const routeIds = useMemo(() => new Set(routeEdges?.flatMap((edge) => [edge.source_id, edge.target_id])), [routeEdges])
  const routeNodes = useMemo(() => routeData?.nodes.filter((node) => routeIds.has(node.id)) ?? emptyNodes, [routeData, routeIds])
  const mainNodes = query.data?.nodes ?? emptyNodes
  const mainEdges = query.data?.edges ?? emptyEdges
  const selected = mainNodes.find((node) => node.id === center)
  const { nodes: extras, edges: pathEdges } = pathNodes
  const display = useMemo(() => studioNeighborhood(
    [...routeNodes, ...extras.filter((node) => highlights.nodes.includes(node.id)), ...mainNodes],
    [...(routeEdges ?? []), ...pathEdges.filter((edge) => highlights.edges.includes(edge.id)), ...mainEdges],
    center, collapsed,
  ), [mainNodes, mainEdges, extras, pathEdges, highlights, center, collapsed, routeEdges, routeNodes])
  const { nodes: displayNodes, edges: displayEdges } = display
  const highlightedNodes = useMemo(() => [...highlights.nodes, ...routeIds], [highlights.nodes, routeIds])
  const highlightedEdges = useMemo(() => [...highlights.edges, ...(routeEdges?.map((edge) => edge.id) ?? [])], [highlights.edges, routeEdges])
  const source = useQuery({
    queryKey: ['snapshot', id, 'source', selected?.id],
    queryFn: ({ signal }) => api.source(id, selected!.path, selected!.start_line,
      selected!.start_line == null ? null : Math.min(selected!.end_line ?? selected!.start_line + 199, selected!.start_line + 199), signal),
    enabled: inspect && !!selected,
  })
  function select(node: string, newDepth: 0 | 1 | 2 = depth) {
    setInspect(false)
    const next = new URLSearchParams(params)
    next.set('node', node)
    next.set('depth', String(newDepth))
    setParams(next)
  }
  function reset() {
    setParams({})
    setInspect(false)
    setKind('')
    setName('')
    setPath('')
    setFilter({ kind: '', name: '', path: '' })
    setCursors([null])
  }
  function setView(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    if ((key === 'to' || key === 'from') && next.get('depth') === '0') next.set('depth', '1')
    setParams(next)
  }
  function endpointName(nodeId: string) {
    return [...mainNodes, ...routeNodes, ...(nodes.data?.items ?? [])]
      .find((node) => node.id === nodeId)?.qualified_name ?? nodeId
  }
  const nodeById = new Map(displayNodes.map((node) => [node.id, node]))
  const direct = connections(displayEdges, center)
  return <div className="page-stack"><Heading eyebrow="Code relationships" title={publicDemo ? 'Dependency graph' : 'Graph Studio'}>{publicDemo ? 'Choose a file or symbol, then follow an import to the source line that connects it.' : 'Browse stored nodes and expand a bounded, directed neighborhood.'}</Heading>
    {ready.isPending && <Busy>Checking graph readiness</Busy>}
    {ready.isError && <ErrorNotice error={ready.error} />}
    {ready.data && !ready.data.graph_analyzed && <Empty>Analyze this snapshot from the repository workspace before using the graph.</Empty>}
    {ready.data?.graph_analyzed && <div className="graph-layout">
      <section className="panel node-panel"><div className="panel-title"><Layers3 size={17} /><h2>Find a node</h2></div>
        <form className="pad stack" onSubmit={(event) => { event.preventDefault(); setFilter({ kind, name: name.trim(), path: path.trim() }); setCursors([null]) }}>
          <label className="field">Qualified name prefix<input maxLength={256} value={name} onChange={(e) => setName(e.target.value)} placeholder="package.module" /></label>
          <label className="field">Exact file path<input maxLength={1024} value={path} onChange={(e) => setPath(e.target.value)} placeholder="src/module.py" /></label>
          <label className="field">Node kind<select value={kind} onChange={(e) => setKind(kinds.find((item) => item === e.target.value) ?? '')}><option value="">All kinds</option>{kinds.map((item) => <option key={item}>{item}</option>)}</select></label>
          <button type="submit"><Search size={15} /> Apply filters</button>
        </form>
        {nodes.isPending && <Busy>Loading nodes</Busy>}
        {nodes.isError && <ErrorNotice error={nodes.error} />}
        {nodes.data?.items.length === 0 && <Empty>No nodes matched these filters.</Empty>}
        <ul className="node-list">{nodes.data?.items.map((node) => <li key={node.id}><button aria-pressed={center === node.id} onClick={() => select(node.id)}><i style={{ background: palette[node.kind] }} /><span><strong>{node.qualified_name}</strong><small>{node.path}</small></span></button></li>)}</ul>
        <div className="pager"><button disabled={cursors.length < 2} onClick={() => setCursors(cursors.slice(0, -1))}>Previous</button><span>Page {cursors.length}</span><button disabled={!nodes.data?.next_cursor} onClick={() => { if (nodes.data?.next_cursor) setCursors([...cursors, nodes.data.next_cursor]) }}>Next</button></div>
      </section>
      <section className="panel graph-panel">
        <div className="panel-title"><Network size={17} /><h2>Neighborhood</h2></div>
        <div className="graph-options">
          <label className="field">Direction<select value={direction} onChange={(e) => setView('direction', e.target.value)}>{directions.map((item) => <option key={item} value={item}>{item === 'both' ? 'Bidirectional' : item}</option>)}</select></label>
          <label className="field">Depth<select disabled={!center} value={collapsed ? 0 : depth} onChange={(e) => select(center, e.target.value === '2' ? 2 : e.target.value === '0' ? 0 : 1)}><option value={0}>Selected node only</option><option value={1}>1 hop</option><option value={2}>2 hops</option></select></label>
          <label className="field">Relationship<select value={relationship} onChange={(e) => setView('relationship', e.target.value)}><option value="">All relationships</option>{available.map((item) => <option key={item}>{item}</option>)}</select></label>
          {!publicDemo && <label className="field">Layout<select value={mode} onChange={(e) => setView('layout', e.target.value)}>
            <option value="auto">Automatic</option><option value="hierarchical">Hierarchical</option><option value="network">Network</option>
          </select></label>}
        </div>
        <div className="pad row">
          <button type="button" disabled={!selected || (!collapsed && depth === 2)} onClick={() => select(center, collapsed ? 1 : 2)}>Expand neighborhood</button>
          <button type="button" disabled={!selected || collapsed} onClick={() => select(center, 0)}>Collapse neighborhood</button>
          <button type="button" onClick={reset}><RotateCcw size={15} /> Reset exploration</button>
        </div>
        {!publicDemo && <section aria-label="Dependency path" className="pad sub-divider stack">
          <h3>Dependency path</h3>
          <p>Choose two nodes using the inspector. Searches follow outgoing static edges for up to {PATH_HOPS} hops using the active relationship filter.</p>
          <p>From <code>{from ? endpointName(from) : 'Choose start'}</code> · To <code>{to ? endpointName(to) : 'Choose destination'}</code></p>
          {(from || to) && <button type="button" className="self-start" onClick={() => {
            const next = new URLSearchParams(params)
            next.delete('from')
            next.delete('to')
            setParams(next)
          }}>Clear path</button>}
          {from && from === to && <p role="status">Choose two distinct nodes.</p>}
          {pathQuery.isFetching && <Busy>Searching directed neighborhood</Busy>}
          {pathQuery.isError && <ErrorNotice error={pathQuery.error} />}
          {routeData?.truncated && to && <p role="status">The path search reached the server’s neighborhood limit.</p>}
          {routeData && to && to !== from && !routeEdges && <p role="status">No directed path found within these search limits. Longer or excluded paths may exist.</p>}
          {routeEdges && <ol className="studio-connections">
            {routeEdges.map((edge) => {
              const origin = routeNodes.find((node) => node.id === edge.source_id)
              const target = routeNodes.find((node) => node.id === edge.target_id)
              return <li key={edge.id}>
                <code>{origin?.qualified_name} → {target?.qualified_name}</code> · {edge.relationship}
                {origin && edge.line != null && <> · <Link className="commit-link" to={sourceCitation(id, { path: origin.path, line: edge.line })}><code>{origin.path}:{edge.line}</code></Link></>}
              </li>
            })}
          </ol>}
        </section>}
        {!center && <Empty>Choose a node to load its neighborhood.</Empty>}
        {center && !uuidPattern.test(center) && <Empty>This node link has an invalid UUID.</Empty>}
        {query.isFetching && <Busy>Loading neighborhood</Busy>}
        {query.isError && <ErrorNotice error={query.error} />}
        {query.data && <>
          {query.data.truncated && !collapsed && <p role="status" className="notice">The server truncated this neighborhood. Narrow the direction, depth, or relationship.</p>}
          {display.truncated && <p role="status" className="notice">The canvas reached its display limit. Narrow the neighborhood to see more detail.</p>}
          {!collapsed && highlights.edges.some((edge) => !displayEdges.some((item) => item.id === edge)) && <p className="notice">Some provenance edges are outside the loaded neighborhoods.</p>}
          <Canvas nodes={displayNodes} edges={displayEdges} center={center} nodeHighlights={highlightedNodes} edgeHighlights={highlightedEdges} onSelect={select}
            mode={mode} snapshot={ready.data} truncation={{ neighborhood: query.data.truncated && !collapsed, rendering: display.truncated, pathSearch: !!routeData?.truncated }}
            parameters={{ selected: center, depth: collapsed ? 0 : depth, direction, relationship, layout: mode, from, to }} />
          <div className="legend">{kinds.map((item) => <span key={item}><i data-kind={item} style={{ background: palette[item] }} />{item}</span>)}
            <span>Solid · Contains</span><span>Dashed · Imports</span>{available.includes('IMPORTS_SYMBOL') && <span>Dotted · Imports symbol</span>}
            <span>→ Static direction. Runtime calls and inferred edges are outside this graph.</span>
          </div>
          {!publicDemo && <section className="pad sub-divider stack" aria-label="Graph statistics">
            <h3>Visible graph</h3>
            <p>{displayNodes.length} nodes · {displayEdges.length} directed relationships</p>
            <p>{kinds.map((item) => item + ' ' + displayNodes.filter((node) => node.kind === item).length).join(' · ')}</p>
            <p>Selected node · {direct.incoming.length} incoming · {direct.outgoing.length} outgoing</p>
          </section>}
          <section className="pad sub-divider stack" aria-label="Selected node inspector">
            {selected && <div className="selected-node"><div><h3>{selected.qualified_name}</h3><p className="muted">{selected.kind}{selected.is_async ? ' · async' : ''} · <code>{selected.path}{selected.start_line != null ? ':' + selected.start_line : ''}</code></p></div>
              <div className="row"><button type="button" aria-expanded={inspect} onClick={() => setInspect(!inspect)}>{inspect ? 'Hide source' : 'Inspect source'}</button>
                <Link className="button quiet" to={sourceCitation(id, { path: selected.path, line: selected.start_line ?? 1 })}>Open file</Link>
                {canDraft && <Link className="button quiet" to={questionDraft(id, selected.qualified_name)}>Draft a question about this node</Link>}
                {!publicDemo && <>
                  <button type="button" onClick={() => setView('from', center)}>Use as path start</button>
                  <button type="button" onClick={() => setView('to', center)}>Use as path destination</button>
                </>}
              </div>
            </div>}
            {selected && (['incoming', 'outgoing'] as const).map((side) => <div key={side}>
              <h4>{side === 'incoming' ? 'Incoming relationships' : 'Outgoing relationships'}</h4>
              {direct[side].length ? <ul className="studio-connections">{direct[side].map((edge) => {
                const other = nodeById.get(side === 'incoming' ? edge.source_id : edge.target_id)
                const origin = nodeById.get(edge.source_id)
                return <li key={edge.id}>
                  {other && <button type="button" className="quiet" onClick={() => select(other.id)}>{other.qualified_name}</button>}
                  {' · '}{edge.relationship}
                  {origin && edge.line != null && <> · <Link className="commit-link" to={sourceCitation(id, { path: origin.path, line: edge.line })}><code>{origin.path}:{edge.line}</code></Link></>}
                </li>
              })}</ul> : <p className="muted">No {side} relationships in this view.</p>}
            </div>)}
            <details className="text-graph"><summary>Text view · {displayNodes.length} nodes, {displayEdges.length} relationships</summary>
              <ul className="pills">{displayNodes.map((node) => <li key={node.id}><button onClick={() => select(node.id)}>{node.qualified_name}</button></li>)}</ul>
              <ul className="edge-list">{displayEdges.map((edge) => <li key={edge.id} className={highlightedEdges.includes(edge.id) ? 'marked' : ''}>
                <span>{nodeById.get(edge.source_id)?.qualified_name}</span><strong>{edge.relationship} →</strong><span>{nodeById.get(edge.target_id)?.qualified_name}</span>
              </li>)}</ul>
            </details>
          </section>
        </>}
        {source.isFetching && <Busy>Loading source</Busy>}
        {source.isError && <ErrorNotice error={source.error} />}
        {inspect && source.data && <EvidencePanel evidence={source.data} start={source.data.actual_range.start_line} end={source.data.actual_range.end_line} path={source.data.path} lines={source.data.lines} url={source.data.permalink} />}
      </section>
    </div>}
  </div>
}
