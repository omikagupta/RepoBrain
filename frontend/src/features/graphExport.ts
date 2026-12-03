import type { GraphEdge, GraphNode, Identity, NodeKind } from '../api/contracts'

export const palette: Record<NodeKind, string> = {
  module: '#8A7259', class: '#9A6358', function: '#5A7669', method: '#777047',
}

type Point = { x: number; y: number }
interface ExportView {
  snapshot: Identity
  nodes: GraphNode[]
  edges: GraphEdge[]
  truncation: { neighborhood: boolean; rendering: boolean; pathSearch: boolean }
  parameters: Record<string, string | number | boolean>
}

export function graphJson(view: ExportView) {
  const { snapshot_id, repository, commit_sha, source_digest } = view.snapshot
  return JSON.stringify({
    format: 'repobrain-bounded-graph-v1', scope: 'bounded visible view', ...view,
    snapshot: { snapshot_id, repository, commit_sha, source_digest },
  }, null, 2)
}

function xml(value: string) {
  return Array.from(value).filter((char) => {
    const point = char.codePointAt(0) ?? 0
    return point === 9 || point === 10 || point === 13 ||
      (point >= 32 && point < 0xD800) || (point >= 0xE000 && point <= 0xFFFD) || point >= 0x10000
  }).join('').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export function graphSvg(view: ExportView, positions: Map<string, Point>, pathEdges: Set<string>) {
  const points = view.nodes.flatMap((node) => {
    const point = positions.get(node.id)
    return point && Number.isFinite(point.x) && Number.isFinite(point.y) ? [point] : []
  })
  const scale = (values: number[], space: number, offset: number, value: number) => {
    const min = Math.min(...values), max = Math.max(...values)
    return max === min ? offset + space / 2 : offset + (value - min) / (max - min) * space
  }
  const xs = points.map((point) => point.x), ys = points.map((point) => point.y)
  const plotted = new Map(view.nodes.flatMap((node) => {
    const point = positions.get(node.id)
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return []
    return [[node.id, { x: scale(xs, 1320, 140, point.x), y: scale(ys, 630, 105, point.y) }] as const]
  }))
  const edges = view.edges.map((edge) => {
    const start = plotted.get(edge.source_id), end = plotted.get(edge.target_id)
    if (!start || !end) return ''
    const distance = Math.hypot(end.x - start.x, end.y - start.y)
    const offset = distance ? Math.min(12 / distance, .35) : 0
    const x = end.x + (start.x - end.x) * offset
    const y = end.y + (start.y - end.y) * offset
    const dash = edge.relationship === 'IMPORTS' ? '8 5' : edge.relationship === 'IMPORTS_SYMBOL' ? '2 4' : 'none'
    const highlighted = pathEdges.has(edge.id)
    const geometry = distance
      ? `M${start.x} ${start.y} L${x} ${y}`
      : `M${x - 8} ${y - 6} C${x - 65} ${y - 80} ${x + 65} ${y - 80} ${x + 8} ${y - 6}`
    return `<path d="${geometry}" fill="none" stroke="${highlighted ? '#98623F' : '#6C665B'}" stroke-width="${highlighted ? 4 : 2}" stroke-dasharray="${dash}" marker-end="url(#arrow)"><title>${xml(edge.relationship)}</title></path>`
  }).join('')
  const nodes = view.nodes.map((node) => {
    const point = plotted.get(node.id)
    if (!point) return ''
    const label = Array.from(node.qualified_name)
    return `<g><title>${xml(node.qualified_name)} · ${xml(node.path)}</title><circle cx="${point.x}" cy="${point.y}" r="10" fill="${palette[node.kind] ?? '#625E4B'}"/><text x="${point.x}" y="${point.y + 28}" text-anchor="middle" paint-order="stroke" stroke="#FFFCF7" stroke-width="4">${xml(label.length > 36 ? label.slice(0, 35).join('') + '…' : node.qualified_name)}</text></g>`
  }).join('')
  const legend = (Object.keys(palette) as NodeKind[]).map((kind, index) =>
    `<circle cx="${32 + index * 140}" cy="813" r="7" fill="${palette[kind]}"/><text x="${48 + index * 140}" y="818">${kind}</text>`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="860" viewBox="0 0 1600 860">
<title>RepoBrain bounded graph view</title><defs><marker id="arrow" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto"><path d="M0 0 L6 3 L0 6 Z" fill="#6C665B"/></marker></defs>
<rect width="1600" height="860" fill="#FFFCF7"/><g fill="#292824" font-family="monospace" font-size="15"><text x="24" y="34">RepoBrain · Bounded graph view · ${view.nodes.length} nodes · ${view.edges.length} edges</text>
<text x="24" y="58">${Object.values(view.truncation).some(Boolean) ? 'Truncated view · ' : ''}Arrowheads point along stored static relationships.</text>
${edges}${nodes}${legend}<text x="620" y="818">Solid: Contains · Dashed: Imports · Dotted: Imports symbol · Brown: Highlighted path</text></g></svg>`
}

export function downloadGraph(blob: Blob, extension: 'json' | 'svg' | 'png') {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'repobrain-bounded-graph.' + extension
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function graphPng(svg: string): Promise<Blob> {
  const image = new Image()
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Graph image rendering is unavailable.')
  ctx.drawImage(image, 0, 0)
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Graph image rendering failed.')))
  })
}
