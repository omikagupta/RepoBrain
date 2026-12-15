import type { GraphEdge, GraphNode, GraphSummary, Identity, Neighborhood, NodePage, Readiness, SearchResponse, Snapshot, SourceWindow } from './contracts'
import type { BrowserSnapshot } from './browserAnalysis'
import { restoreBrowserSnapshots } from './browserStorage'
import { sourceLines } from './validation'

export const publicDemo = import.meta.env.MODE === 'pages'

interface SnapshotBundle {
  snapshot: Identity
  summary: GraphSummary
  nodes: GraphNode[]
  edges: GraphEdge[]
  files: Record<string, { text: string; sha256: string }>
}

let imported: BrowserSnapshot[] = []
let storageIssue: string | null = null
let restoring: Promise<void> | undefined

export function importedSnapshot(id: string) { return imported.find(item => item.snapshot.snapshot_id === id) }
export function browserLibrary() { return { snapshots: imported, storageIssue } }
export function refreshBrowserLibrary() {
  restoring = Promise.all([restoreBrowserSnapshots(), loadSample()]).then(([{ records, invalid }, sample]) => {
    imported = records.filter(item => item.snapshot.snapshot_id !== sample.snapshot.snapshot_id)
    storageIssue = invalid || imported.length !== records.length
      ? 'Some stored snapshots could not be reopened. Re-import them or clear browser storage.' : null
  }).catch(() => {
    storageIssue = 'Browser storage is unavailable. You can still open the Tomli demo.'
  })
  return restoring
}
function restoreLibrary() { return restoring ?? refreshBrowserLibrary() }

async function loadSample(): Promise<SnapshotBundle> {
  const { default: data } = await import('../../pages-data/snapshot.json')
  return data as SnapshotBundle
}

async function load(id?: string, signal?: AbortSignal): Promise<SnapshotBundle> {
  if (id && publicDemo) await restoreLibrary()
  const saved = id ? importedSnapshot(id) : undefined
  if (saved) {
    signal?.throwIfAborted()
    const { snapshot, files, analysis } = saved
    return { snapshot, files, ...analysis }
  }
  const data = await loadSample()
  signal?.throwIfAborted()
  if (id && data.snapshot.snapshot_id !== id) throw new Error('Snapshot is unavailable in the public demo.')
  return data
}

const policy = 'browser-token-count-v1'
const blob = (identity: Identity, path: string, first: number | null, last: number | null) =>
  'https://github.com/' + identity.repository + '/blob/' + identity.commit_sha + '/' +
  path.split('/').map((part) => encodeURIComponent(part)).join('/') +
  (first === null ? '' : '#L' + first + (last === first ? '' : '-L' + last))

const tokenize = (value: string): string[] => value.toLowerCase().match(/[a-z0-9_]+/g) ?? []
const hash = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest(
  'SHA-256', new TextEncoder().encode(value))), (byte) => byte.toString(16).padStart(2, '0')).join('')

export const pages = {
  async manifest(signal?: AbortSignal) {
    const tomli = (await load(undefined, signal)).snapshot
    await restoreLibrary()
    signal?.throwIfAborted()
    return [tomli, ...imported.map(item => item.snapshot)]
  },
  async files(id: string, signal?: AbortSignal) { return Object.keys((await load(id, signal)).files).sort() },
  async learnGraph(id: string, signal?: AbortSignal) {
    const { nodes, edges } = await load(id, signal)
    return { nodes, edges }
  },
  async snapshot(id: string, signal?: AbortSignal): Promise<Snapshot> {
    const { snapshot, files } = await load(id, signal)
    return { ...snapshot, state: 'completed' as const, file_count: Object.keys(files).length, error: null }
  },
  async readiness(id: string, signal?: AbortSignal): Promise<Readiness> {
    return { ...(await load(id, signal)).snapshot, graph_analyzed: true, lexical_version: policy, vector_version: null, generation_configured: false }
  },
  async summary(id: string, signal?: AbortSignal) { return (await load(id, signal)).summary },
  async nodes(id: string, filters: { kind: string; name: string; path: string; cursor: string | null }, signal?: AbortSignal): Promise<NodePage> {
    const { nodes } = await load(id, signal)
    const filtered = nodes.filter((node) => (!filters.kind || node.kind === filters.kind)
      && node.qualified_name.startsWith(filters.name) && (!filters.path || node.path === filters.path))
    const offset = Number(filters.cursor ?? 0)
    return { items: filtered.slice(offset, offset + 24), next_cursor: offset + 24 < filtered.length ? String(offset + 24) : null }
  },
  async neighborhood(id: string, center: string, direction: 'incoming' | 'outgoing' | 'both', depth: 1 | 2,
    relationships: string[], signal?: AbortSignal): Promise<Neighborhood> {
    const { nodes, edges } = await load(id, signal)
    if (!nodes.some((node) => node.id === center)) throw new Error('Node is unavailable in this snapshot.')
    const visited = new Set([center])
    let frontier = [center]
    const included = new Map<string, GraphEdge>()
    for (let hop = 0; hop < depth; hop++) {
      const next = new Set<string>()
      for (const edge of edges) {
        if (relationships.length && !relationships.includes(edge.relationship)) continue
        if (!(direction !== 'incoming' && frontier.includes(edge.source_id))
          && !(direction !== 'outgoing' && frontier.includes(edge.target_id))) continue
        included.set(edge.id, edge)
        for (const node of [edge.source_id, edge.target_id]) if (!visited.has(node)) next.add(node)
      }
      frontier = [...next]
      frontier.forEach((node) => visited.add(node))
    }
    return { snapshot_id: id, center_node_id: center, depth,
      nodes: nodes.filter((node) => visited.has(node.id)), edges: [...included.values()], truncated: false }
  },
  async source(id: string, path: string, start: number | null, end: number | null, signal?: AbortSignal): Promise<SourceWindow> {
    const { snapshot, files } = await load(id, signal)
    if (!Object.hasOwn(files, path)) throw new Error('Source file is unavailable in this snapshot.')
    const file = files[path]
    const first = start ?? 1
    const lines = sourceLines(file.text).slice(first - 1, Math.min(end ?? first + 199, first + 199))
      .map((text, index) => ({ line_number: first + index, text }))
    const actual = { start_line: lines.length ? first : null, end_line: lines.at(-1)?.line_number ?? null }
    return { ...snapshot, path, requested_range: { start_line: start, end_line: end }, actual_range: actual,
      lines, content_sha256: file.sha256, permalink: blob(snapshot, path, actual.start_line, actual.end_line) }
  },
  async search(id: string, query: string, limit: number, signal?: AbortSignal): Promise<SearchResponse> {
    const { snapshot, files } = await load(id, signal)
    const terms = [...new Set(tokenize(query))]
    const hits = Object.entries(files).flatMap(([path, file]) => {
      const lines = file.text.match(/[^\r\n]*(?:\r\n|\r|\n|$)/g)?.filter(Boolean) ?? []
      const chunks = []
      for (let offset = 0; offset < lines.length; offset += 12) {
        const window = lines.slice(offset, offset + 12)
        const text = window.join('')
        const tokens = tokenize(text)
        if (!terms.length || !terms.every((term) => tokens.includes(term))) continue
        const start_line = offset + 1
        const end_line = offset + window.length
        chunks.push({ ...snapshot, path, start_line, end_line, text,
          score: tokens.filter((token) => terms.includes(token)).length,
          chunk_id: path + ':' + start_line, source_file_id: path, source_sha256: file.sha256,
          permalink: blob(snapshot, path, start_line, end_line) })
      }
      return chunks
    }).sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : a.path > b.path ? 1 : a.start_line - b.start_line))
    const results = await Promise.all(hits.slice(0, limit).map(async (hit, index) =>
      ({ ...hit, rank: index + 1, content_sha256: await hash(hit.text) })))
    signal?.throwIfAborted()
    return { ...snapshot, query, chunking_version: policy, results }
  },
}
