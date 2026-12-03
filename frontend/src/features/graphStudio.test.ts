import { expect, test } from 'vitest'
import type { GraphEdge, GraphNode } from '../api/contracts'
import { connections, MAX_STUDIO_EDGES, MAX_STUDIO_NODES, studioNeighborhood } from './graphStudio'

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
