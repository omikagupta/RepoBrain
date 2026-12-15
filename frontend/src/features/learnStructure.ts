import type { GraphEdge, GraphNode } from '../api/contracts'
import { sourceLanguageLabel } from './browserGuide'

export const learnListLimit = 8
export const learnEvidenceLimit = 6

export function parentFolder(path: string) { return path.slice(0, Math.max(0, path.lastIndexOf('/'))) }

export function learnFolderUrl(id: string, folder: string) {
  return '/snapshots/' + id + '/learn' + (folder ? '?' + new URLSearchParams({ folder }) : '')
}

export function learnFileUrl(id: string, file: string) {
  return '/snapshots/' + id + '/learn?' + new URLSearchParams({ file })
}

export function folderView(files: string[], requested: string, recommended: string[]) {
  const matching = (folder: string) => files.filter(file => !folder || file.startsWith(folder + '/'))
  const folder = requested && matching(requested).length ? requested : ''
  const retained = matching(folder)
  const folders = new Map<string, string[]>()
  const direct: string[] = []
  for (const file of retained) {
    const next = file.slice(folder.length + Number(!!folder)).split('/')[0]
    if (parentFolder(file) === folder) direct.push(file)
    else {
      const path = folder ? folder + '/' + next : next
      const group = folders.get(path)
      if (group) group.push(file)
      else folders.set(path, [file])
    }
  }
  const priority = new Map(recommended.map((file, i) => [file, i]))
  const sortFiles = (a: string, b: string) => (priority.get(a) ?? Infinity) - (priority.get(b) ?? Infinity) || compare(a, b)
  return {
    folder,
    retained: retained.length,
    direct: direct.sort(sortFiles),
    children: [...folders].sort(([a], [b]) => compare(a, b)).map(([path, group]) => ({
      path, count: group.length, languages: folderLanguages(group),
    })),
    languages: folderLanguages(retained),
  }
}

function compare(a: string, b: string) { return a < b ? -1 : a === b ? 0 : 1 }

function folderLanguages(files: string[]) {
  return [...new Set(files.map(sourceLanguageLabel).filter(label => label !== undefined))].sort(compare)
}

interface LearnConnection {
  id: string
  direction: 'incoming' | 'outgoing'
  source: GraphNode
  target: GraphNode
  line: number
}

export function fileRelationships(files: string[], path: string, nodes: GraphNode[], edges: GraphEdge[]) {
  const retained = new Set(files)
  const byId = new Map(nodes.filter(node => retained.has(node.path)).map(node => [node.id, node]))
  const imports: LearnConnection[] = []
  const definitions: GraphNode[] = []
  const seenDefinitions = new Set<string>()
  const seenImports = new Set<string>()
  for (const edge of edges) {
    if (!Number.isSafeInteger(edge.line) || edge.line == null || edge.line < 1) continue
    const source = byId.get(edge.source_id)
    const target = byId.get(edge.target_id)
    if (!source || !target || source.id === target.id) continue
    if (edge.relationship === 'CONTAINS' && source.path === path && target.path === path &&
      target.start_line === edge.line && !seenDefinitions.has(target.id)) {
      definitions.push(target)
      seenDefinitions.add(target.id)
    }
    if (edge.relationship === 'IMPORTS' && source.path !== target.path &&
      (source.path === path || target.path === path)) {
      const statement = JSON.stringify([source.path, target.path, edge.line])
      if (seenImports.has(statement)) continue
      seenImports.add(statement)
      imports.push({ id: edge.id, direction: source.path === path ? 'outgoing' : 'incoming', source, target, line: edge.line })
    }
  }
  imports.sort((a, b) => compare(b.direction, a.direction) || compare(a.source.path, b.source.path) ||
    a.line - b.line || compare(a.target.path, b.target.path) || compare(a.id, b.id))
  definitions.sort((a, b) => (a.start_line ?? 0) - (b.start_line ?? 0) ||
    compare(a.qualified_name, b.qualified_name) || compare(a.id, b.id))
  const module = nodes.filter(node => node.path === path && node.kind === 'module' && node.start_line === 1)
    .reduce<GraphNode | undefined>((best, node) => !best || (node.end_line ?? 0) > (best.end_line ?? 0) ? node : best, undefined)
  return {
    imports: imports.slice(0, learnEvidenceLimit),
    definitions: definitions.slice(0, learnEvidenceLimit),
    importCount: imports.length,
    definitionCount: definitions.length,
    module,
  }
}
