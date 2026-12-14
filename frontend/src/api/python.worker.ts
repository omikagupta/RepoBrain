import { Language, Parser, type Node } from 'web-tree-sitter'
import runtime from 'web-tree-sitter/tree-sitter.wasm?url'
import grammar from 'tree-sitter-python/tree-sitter-python.wasm?url'
import { graphLimits, type BrowserAnalysis, type DiagnosticKind } from './browserAnalysis'
import type { GraphNode } from './contracts'
import { importLimits, type ImportedSnapshot } from './githubImport'
import { sourceLines } from './validation'

interface Module {
  node: GraphNode
  isPackage: boolean
  packageName: string
  imports: { from: string | null; names: string[]; line: number; column: number }[]
  hasPackageBindings: boolean
}

function moduleParts(path: string) {
  const parts = path.replace(/^src\//, '').replace(/\.py$/, '').split('/')
  if (parts.at(-1) === '__init__') parts.pop()
  return parts
}

function importName(node: Node) {
  return (node.type === 'aliased_import' ? node.childForFieldName('name')?.text : node.text) ?? ''
}

async function analyze(input: ImportedSnapshot): Promise<BrowserAnalysis> {
  await Parser.init({ locateFile: () => runtime })
  const parser = new Parser()
  try {
    parser.setLanguage(await Language.load(grammar))
    const snapshot = input.snapshot
    const nodes: BrowserAnalysis['nodes'] = []
    const edges: BrowserAnalysis['edges'] = []
    const diagnostics: BrowserAnalysis['diagnostics'] = []
    const modules = new Map<string, Module[]>()
    const sources: Module[] = []
    let diagnosticCount = 0
    let visits = 0
    let bytes = 0
    const files = Object.entries(input.files).sort(([a], [b]) => a < b ? -1 : 1)
    if (files.length > importLimits.files) throw new Error('Too many files for browser analysis.')
    function diagnostic(path: string, line: number, kind: DiagnosticKind, detail: string) {
      diagnosticCount++
      if (diagnostics.length < graphLimits.diagnostics) diagnostics.push({ path, line, kind, detail: detail.slice(0, 180) })
    }
    function node(path: string, kind: GraphNode['kind'], name: string, start: number | null, end: number | null, isAsync = false) {
      if (nodes.length >= graphLimits.nodes || name.length > 1024) throw new Error('The project exceeds the browser graph size limit.')
      const entry: GraphNode = { id: '00000000-0000-4000-8000-' + String(nodes.length + 1).padStart(12, '0'),
        snapshot_id: snapshot.snapshot_id, kind, qualified_name: name, path, start_line: start, end_line: end, is_async: isAsync }
      nodes.push(entry)
      return entry
    }
    function edge(source: GraphNode, target: GraphNode, relationship: 'CONTAINS' | 'IMPORTS', line: number | null, column: number | null, provenance: string) {
      if (edges.length >= graphLimits.edges) throw new Error('The project exceeds the browser relationship limit.')
      edges.push({ id: 'browser-edge-' + edges.length, source_id: source.id, target_id: target.id,
        snapshot_id: snapshot.snapshot_id, relationship, line, column, provenance: provenance.slice(0, 180) })
    }

    for (const [path, { text }] of files) {
      const fileBytes = new TextEncoder().encode(text).length
      bytes += fileBytes
      if (fileBytes > importLimits.fileBytes || bytes > importLimits.totalBytes) throw new Error('Source exceeds the browser analysis byte limit.')
      // Tree-sitter expects LF for line counting. Stored source remains untouched.
      const normalized = text.replace(/\r\n?/g, '\n')
      const lines = sourceLines(normalized).length
      const parts = moduleParts(path)
      const importable = parts.length > 0 && parts.every(part => /^[A-Za-z_][A-Za-z_0-9]*$/.test(part))
      const name = importable ? parts.join('.') : path
      const isPackage = path === '__init__.py' || path.endsWith('/__init__.py')
      const moduleNode = node(path, 'module', name, lines ? 1 : null, lines || null)
      const module: Module = { node: moduleNode, isPackage,
        packageName: importable ? (isPackage ? name : parts.slice(0, -1).join('.')) : '',
        imports: [], hasPackageBindings: false }
      sources.push(module)
      if (importable) modules.set(name, [...(modules.get(name) ?? []), module])
      const tree = parser.parse(normalized)
      if (!tree) throw new Error('The Python parser did not return a syntax tree.')
      try {
        // A nonempty module can bind names dynamically. Do not decide between
        // an attribute and an equally named submodule in that case.
        module.hasPackageBindings = tree.rootNode.namedChildren.some(child => child?.type !== 'comment')
        if (tree.rootNode.hasError) {
          diagnostic(path, 1, 'syntax', 'Syntax errors were found. The original file is readable, but its definitions and imports were omitted.')
          continue
        }
        const pending: { syntax: Node; parent: GraphNode }[] = [{ syntax: tree.rootNode, parent: moduleNode }]
        while (pending.length) {
          if (++visits > graphLimits.visits) throw new Error('The project exceeds the browser syntax analysis limit.')
          const { syntax, parent } = pending.pop()!
          let owner = parent
          if (syntax.type === 'class_definition' || syntax.type === 'function_definition') {
            const symbol = syntax.childForFieldName('name')?.text
            if (symbol) {
              const first = syntax.parent?.type === 'decorated_definition' ? syntax.parent : syntax
              const start = first.startPosition.row + 1
              const end = Math.min(lines, syntax.endPosition.row + (syntax.endPosition.column ? 1 : 0))
              owner = node(path, syntax.type === 'class_definition' ? 'class' : parent.kind === 'class' ? 'method' : 'function',
                parent.qualified_name + '.' + symbol, start, Math.max(start, end),
                syntax.children.some(child => child?.type === 'async'))
              edge(parent, owner, 'CONTAINS', start, null, 'Definition in stored Python source')
            }
          }
          const line = syntax.startPosition.row + 1
          if (syntax.type === 'import_statement' || syntax.type === 'import_from_statement') {
            const from = syntax.childForFieldName('module_name')?.text ?? null
            const names = syntax.childrenForFieldName('name').filter(child => child !== null).map(importName).filter(Boolean)
            // Tree-sitter columns use UTF-16 positions in the browser binding.
            if (!names.length || syntax.namedChildren.some(child => child?.type === 'wildcard_import')) {
              diagnostic(path, line, 'unsupported', 'Wildcard or unsupported import')
            } else module.imports.push({ from, names, line, column: syntax.startPosition.column })
          } else if (syntax.type === 'future_import_statement' ||
            (syntax.type === 'call' && /^(?:__import__|importlib\.import_module)$/.test(syntax.childForFieldName('function')?.text ?? ''))) {
            diagnostic(path, line, 'unsupported', 'Future or dynamic import')
          }
          const children = syntax.namedChildren.filter(child => child !== null)
          if (children.length + pending.length + visits > graphLimits.visits) throw new Error('The project exceeds the browser syntax analysis limit.')
          for (let i = children.length - 1; i >= 0; i--) pending.push({ syntax: children[i], parent: owner })
        }
      } finally { tree.delete() }
    }

    function lookup(name: string): Module | 'ambiguous' | 'unsupported' | undefined {
      const exact = modules.get(name) ?? []
      if (exact.length > 1) return 'ambiguous'
      if (!exact.length) return undefined
      const parts = name.split('.')
      for (let length = 1; length < parts.length; length++) {
        const parents = modules.get(parts.slice(0, length).join('.')) ?? []
        if (parents.length > 1) return 'ambiguous'
        if (!parents[0]?.isPackage) return 'unsupported'
      }
      return exact[0]
    }

    for (const source of sources) {
      for (const entry of source.imports) {
        let from = entry.from
        if (from?.startsWith('.')) {
          const dots = /^\.+/.exec(from)![0].length
          const parts = source.packageName ? source.packageName.split('.') : []
          const context = lookup(source.packageName)
          const current = lookup(source.node.qualified_name)
          if (dots > parts.length || typeof context !== 'object' || !context.isPackage || current !== source) {
            diagnostic(source.node.path, entry.line, context === 'ambiguous' || current === 'ambiguous' ? 'ambiguous' : 'unresolved',
              'Relative import lacks a unique package context')
            continue
          }
          from = [...parts.slice(0, parts.length - dots + 1), from.slice(dots)].filter(Boolean).join('.')
        }
        const targets = new Set<GraphNode>()
        for (const imported of entry.names) {
          const name = from ? from + '.' + imported : imported
          const base = from ? lookup(from) : undefined
          const exact = lookup(name)
          if (base === 'ambiguous' || exact === 'ambiguous' ||
            (typeof exact === 'object' && typeof base === 'object' && base.hasPackageBindings)) {
            diagnostic(source.node.path, entry.line, 'ambiguous', name)
            continue
          }
          if (base === 'unsupported' || exact === 'unsupported') {
            diagnostic(source.node.path, entry.line, 'unsupported', 'No unique regular package for ' + name)
            continue
          }
          const target = exact ?? base
          if (!target) {
            diagnostic(source.node.path, entry.line, 'unresolved', name)
            continue
          }
          targets.add(target.node)
          if (from && !exact) diagnostic(source.node.path, entry.line, 'unsupported', 'Symbol resolution is outside this browser analysis: ' + name)
        }
        for (const target of targets) if (target !== source.node) edge(source.node, target, 'IMPORTS', entry.line, entry.column, 'Resolved static local module import')
      }
    }
    return { nodes, edges, diagnostics, summary: { ...snapshot, analyzed_files: files.length,
      node_count: nodes.length, edge_count: edges.length, diagnostic_count: diagnosticCount,
      supported_relationships: ['CONTAINS', 'IMPORTS'] } }
  } finally { parser.delete() }
}

self.onmessage = async (event: MessageEvent<ImportedSnapshot>) => {
  try { self.postMessage({ analysis: await analyze(event.data) }) }
  catch (error) { self.postMessage({ error: error instanceof Error ? error.message : 'Browser analysis failed.' }) }
}
