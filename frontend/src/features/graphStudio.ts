import type { GraphEdge, GraphNode } from '../api/contracts'

export const MAX_STUDIO_NODES = 100
export const MAX_STUDIO_EDGES = 200

export function studioNeighborhood(
  nodes: GraphNode[], edges: GraphEdge[], center: string, collapsed: boolean,
) {
  const unique = new Map(nodes.map((node) => [node.id, node]))
  const selected = unique.get(center)
  const nodeCount = unique.size
  unique.delete(center)
  const visibleNodes = [
    ...(selected ? [selected] : []),
    ...(collapsed ? [] : [...unique.values()]),
  ].slice(0, MAX_STUDIO_NODES)
  const visibleIds = new Set(visibleNodes.map((node) => node.id))
  const eligible = collapsed ? [] : [...new Map(edges.filter(
    (edge) => visibleIds.has(edge.source_id) && visibleIds.has(edge.target_id),
  ).map((edge) => [edge.id, edge])).values()]
  const visibleEdges = eligible.slice(0, MAX_STUDIO_EDGES)
  return {
    nodes: visibleNodes, edges: visibleEdges,
    truncated: !collapsed && (nodeCount > MAX_STUDIO_NODES || eligible.length > MAX_STUDIO_EDGES),
  }
}

export function connections(edges: GraphEdge[], center: string) {
  return {
    incoming: edges.filter((edge) => edge.target_id === center),
    outgoing: edges.filter((edge) => edge.source_id === center),
  }
}
