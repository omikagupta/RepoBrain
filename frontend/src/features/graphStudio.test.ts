import { expect, test } from 'vitest'
import type { GraphEdge, GraphNode } from '../api/contracts'
import { connections, MAX_STUDIO_EDGES, MAX_STUDIO_NODES, shortestPath, studioNeighborhood } from './graphStudio'
import { graphJson, graphSvg } from './graphExport'

const node = (id: string): GraphNode => ({
  id, snapshot_id: 'snapshot', kind: 'module', qualified_name: id, path: id + '.py',
  start_line: 1, end_line: 1, is_async: false,
})
const edge = (id: string, source_id: string, target_id: string): GraphEdge => ({
  id, snapshot_id: 'snapshot', source_id, target_id, relationship: 'IMPORTS',
  line: 1, column: 0, provenance: 'fixture',
})

test('caps combined neighborhoods and keeps the center without dangling edges', () => {
  const nodes = Array.from({ length: 130 }, (_, index) => node(String(index)))
  const edges = Array.from({ length: 230 }, (_, index) => edge(String(index), '129', '1'))
  const view = studioNeighborhood(nodes, [edge('outside', '129', '128'), ...edges], '129', false)
  expect(view.nodes).toHaveLength(MAX_STUDIO_NODES)
  expect(view.nodes[0].id).toBe('129')
  expect(view.edges).toHaveLength(MAX_STUDIO_EDGES)
  expect(view.edges.every((item) => item.target_id === '1')).toBe(true)
  expect(view.truncated).toBe(true)
})

test('deduplicates shared edges, preserves static direction, and collapses to the selection', () => {
  const nodes = [node('a'), node('b'), node('b')]
  const outgoing = edge('1', 'a', 'b')
  const incoming = edge('2', 'b', 'a')
  const edges = [outgoing, incoming, outgoing]
  expect(connections(studioNeighborhood(nodes, edges, 'a', false).edges, 'a'))
    .toEqual({ incoming: [incoming], outgoing: [outgoing] })
  expect(studioNeighborhood(nodes, edges, 'a', true))
    .toEqual({ nodes: [nodes[0]], edges: [], truncated: false })
  expect(studioNeighborhood([], [], 'a', false).nodes).toEqual([])
})

test('finds a shortest directed path within two hops and bounded edge input', () => {
  const ab = edge('ab', 'a', 'b'), bc = edge('bc', 'b', 'c'), cd = edge('cd', 'c', 'd')
  const ca = edge('ca', 'c', 'a'), ac = edge('ac', 'a', 'c')
  expect(shortestPath([ab, bc, cd, ca], 'a', 'c')).toEqual([ab, bc])
  expect(shortestPath([ab, bc, cd, ca, ac], 'a', 'c')).toEqual([ac])
  expect(shortestPath([ab, bc, cd, ca], 'a', 'd')).toBeNull()
  expect(shortestPath([ab, bc], 'c', 'a')).toBeNull()
  expect(shortestPath([...Array<GraphEdge>(MAX_STUDIO_EDGES).fill(ab), bc], 'a', 'c')).toBeNull()
})

test('exports only the bounded view and escapes repository text in SVG', () => {
  const unsafe = { ...node('a'), qualified_name: '<script>&', path: 'src/<x>.py' }
  const view = {
    snapshot: { snapshot_id: 'snapshot', repository: 'sample/repo', commit_sha: 'a'.repeat(40) },
    nodes: [unsafe, node('b')], edges: [edge('ab', 'a', 'b')],
    truncation: { neighborhood: true, rendering: false, pathSearch: false },
    parameters: { depth: 1, selected: 'a' },
  }
  expect(JSON.parse(graphJson(view))).toMatchObject({ scope: 'bounded visible view', ...view })
  const svg = graphSvg(view, new Map([['a', { x: 1, y: 2 }], ['b', { x: 3, y: 4 }]]), new Set(['ab']))
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  expect(doc.querySelector('parsererror, script')).toBeNull()
  expect(doc.querySelector('g > title')?.textContent).toContain('src/<x>.py')
  expect(doc.querySelector('path[marker-end]')).not.toBeNull()
  expect(svg).toContain('Dashed: Imports')
  expect(svg).toContain('Truncated view')
})
