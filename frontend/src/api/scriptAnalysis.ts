import { Language, Parser, type Node } from 'web-tree-sitter'
import runtime from 'web-tree-sitter/tree-sitter.wasm?url'
import javascript from 'tree-sitter-javascript/tree-sitter-javascript.wasm?url'
import typescript from 'tree-sitter-typescript/tree-sitter-typescript.wasm?url'
import tsx from 'tree-sitter-typescript/tree-sitter-tsx.wasm?url'
import { graphLimits, sourceLanguage, type AnalysisBudget, type BrowserAnalysis, type DiagnosticKind } from './browserAnalysis'
import type { GraphNode } from './contracts'
import type { ImportedSnapshot } from './githubImport'
import { sourceLines } from './validation'

const grammars = { javascript, typescript, tsx }
const extensions = ['.js', '.jsx', '.ts', '.tsx']
type ImportResult = { path: string } | { kind: DiagnosticKind; detail: string }

function isTypeOnly(statement: Node) {
  if (statement.children.some(child => child?.type === 'type')) return true
  const clause = statement.namedChildren.find(child => child?.type === 'import_clause')
  const bindings = clause?.namedChildren[0]
  return clause?.namedChildCount === 1 && bindings?.type === 'named_imports' &&
    bindings.namedChildren.some(child => child?.type === 'import_specifier') &&
    bindings.namedChildren.filter(child => child?.type === 'import_specifier')
      .every(child => child?.children.some(token => token?.type === 'type' && !token.isNamed))
}

function resolveImport(path: string, specifier: string, available: ReadonlySet<string>): ImportResult {
  if (/^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(specifier) || /[\\?#%]/.test(specifier)) {
    return { kind: 'unsupported', detail: 'URL, alias, query or escaped import: ' + specifier }
  }
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
    return { kind: 'external', detail: 'Bare package name or configured alias: ' + specifier }
  }
  if (specifier.includes('//')) {
    return { kind: 'unsupported', detail: 'Non-canonical relative import path: ' + specifier }
  }
  const parts = path.split('/').slice(0, -1)
  for (const part of specifier.split('/')) {
    if (part === '..') {
      if (!parts.length) return { kind: 'unsupported', detail: 'Import leaves the repository: ' + specifier }
      parts.pop()
    } else if (part && part !== '.') parts.push(part)
  }
  const target = parts.join('/')
  const suffix = parts.at(-1)?.match(/\.[^.]+$/)?.[0]
  const directory = specifier.endsWith('/') || /\/\.{1,2}$/.test(specifier)
  if (suffix && !directory && !extensions.includes(suffix)) return { kind: 'unsupported', detail: 'Unsupported file extension: ' + specifier }
  const prefix = target ? target + '/' : ''
  const candidates = suffix && !directory ? [target] : extensions.flatMap(extension => [
    ...(!directory ? [target + extension] : []), prefix + 'index' + extension,
  ])
  const matches = candidates.filter(candidate => available.has(candidate))
  if (matches.length > 1) return { kind: 'ambiguous', detail: specifier + ' matches ' + matches.join(', ') }
  if (!matches.length) return { kind: 'unresolved', detail: 'No matching file in this snapshot: ' + specifier }
  return { path: matches[0] }
}

function definition(syntax: Node, parent: GraphNode): { kind: GraphNode['kind']; name: string } | undefined {
  const name = syntax.childForFieldName('name')
  if (!name) return
  if (['class_declaration', 'abstract_class_declaration', 'class'].includes(syntax.type) && name.type !== 'computed_property_name') {
    return { kind: 'class', name: name.text }
  }
  if (['function_declaration', 'generator_function_declaration'].includes(syntax.type)) return { kind: 'function', name: name.text }
  if (syntax.type === 'method_definition' && syntax.parent?.type === 'class_body' && parent.kind === 'class' &&
    ['property_identifier', 'private_property_identifier', 'identifier'].includes(name.type)) {
    return { kind: 'method', name: name.text }
  }
  const value = syntax.childForFieldName('value')
  if (syntax.type === 'variable_declarator' && name.type === 'identifier' && value &&
    ['arrow_function', 'function_expression', 'generator_function'].includes(value.type)) return { kind: 'function', name: name.text }
}

export async function analyzeScript(input: ImportedSnapshot, budget: AnalysisBudget, prior: BrowserAnalysis): Promise<BrowserAnalysis> {
  await Parser.init({ locateFile: () => runtime })
  const parser = new Parser()
  const nodes: BrowserAnalysis['nodes'] = []
  const edges: BrowserAnalysis['edges'] = []
  const diagnostics: BrowserAnalysis['diagnostics'] = []
  const index = new Map<string, GraphNode>()
  const found: { origin: GraphNode; specifier: string; line: number; column: number }[] = []
  let diagnosticCount = 0
  const snapshot = input.snapshot
  const files = Object.entries(input.files).sort(([a], [b]) => a < b ? -1 : 1)
  const languages = new Map<string, Language>()
  function report(path: string, line: number, kind: DiagnosticKind, detail: string) {
    diagnosticCount++
    if (prior.diagnostics.length + diagnostics.length < graphLimits.diagnostics) diagnostics.push({ path, line, kind, detail: detail.slice(0, 180) })
  }
  function addNode(path: string, kind: GraphNode['kind'], name: string, start: number | null, end: number | null, isAsync = false) {
    const count = prior.nodes.length + nodes.length
    if (count >= graphLimits.nodes || name.length > 1024) throw Error('The project exceeds the browser graph size limit.')
    const node: GraphNode = { id: '00000000-0000-4000-8000-' + String(count + 1).padStart(12, '0'),
      snapshot_id: snapshot.snapshot_id, path, kind, qualified_name: name, start_line: start, end_line: end, is_async: isAsync }
    nodes.push(node)
    return node
  }
  function addEdge(source: GraphNode, target: GraphNode, relationship: 'CONTAINS' | 'IMPORTS', line: number, column: number | null) {
    const count = prior.edges.length + edges.length
    if (count >= graphLimits.edges) throw Error('The project exceeds the browser relationship limit.')
    edges.push({ id: 'browser-edge-' + count, snapshot_id: snapshot.snapshot_id, source_id: source.id,
      target_id: target.id, relationship, line, column,
      provenance: relationship === 'IMPORTS' ? 'Resolved relative ES import' : 'Definition in stored source' })
  }

  try {
    for (const [path, file] of files) {
      const dialect = sourceLanguage(path)
      if (dialect !== 'javascript' && dialect !== 'typescript' && dialect !== 'tsx') continue
      let language = languages.get(dialect)
      if (!language) {
        language = await Language.load(grammars[dialect])
        languages.set(dialect, language)
      }
      parser.setLanguage(language)
      const lines = sourceLines(file.text).length
      const module = addNode(path, 'module', path, lines ? 1 : null, lines || null)
      index.set(path, module)
      const tree = parser.parse(file.text.replace(/\r\n?/g, '\n'))
      if (!tree) throw Error('The browser parser did not return a syntax tree.')
      try {
        if (tree.rootNode.hasError) {
          report(path, 1, 'syntax', 'Syntax errors were found. This file remains readable.')
          continue
        }
        const pending: { syntax: Node; parent: GraphNode }[] = [{ syntax: tree.rootNode, parent: module }]
        while (pending.length) {
          if (++budget.visits > graphLimits.visits) throw Error('The project exceeds the browser syntax analysis limit.')
          const { syntax, parent } = pending.pop()!
          const line = syntax.startPosition.row + 1
          let owner = parent
          const symbol = definition(syntax, parent)
          if (symbol) {
            const end = Math.min(lines, syntax.endPosition.row + (syntax.endPosition.column ? 1 : 0))
            const value = syntax.type === 'variable_declarator' ? syntax.childForFieldName('value') : syntax
            owner = addNode(path, symbol.kind, parent.qualified_name + '.' + symbol.name, line, Math.max(line, end),
              !!value?.children.some(child => child?.type === 'async'))
            addEdge(parent, owner, 'CONTAINS', line, null)
          }
          if (syntax.type === 'import_statement') {
            const literal = syntax.childForFieldName('source')?.text
            if (!literal || !/^(["'])[^"'\\\r\n]+\1$/.test(literal) || isTypeOnly(syntax)) {
              report(path, line, 'unsupported', 'Type-only, escaped or unsupported import statement')
            } else {
              if (found.length >= graphLimits.visits) throw Error('The project exceeds the browser import limit.')
              found.push({ origin: module, specifier: literal.slice(1, -1), line, column: syntax.startPosition.column })
            }
          } else if (syntax.type === 'import_alias') {
            report(path, line, 'unsupported', 'TypeScript import assignment')
          } else if (syntax.type === 'call_expression') {
            const target = syntax.childForFieldName('function')?.text
            if (target === 'import' || target === 'require' || target === 'require.resolve') {
              report(path, line, 'unsupported', 'Dynamic import or CommonJS require')
            }
          } else if (syntax.type === 'export_statement' && syntax.childForFieldName('source')) {
            report(path, line, 'unsupported', 'Re-export resolution is outside this analysis')
          }
          const children = syntax.namedChildren.filter(child => child !== null)
          if (children.length + pending.length + budget.visits > graphLimits.visits) throw Error('The project exceeds the browser syntax analysis limit.')
          for (let index = children.length - 1; index >= 0; index--) pending.push({ syntax: children[index], parent: owner })
        }
      } finally { tree.delete() }
    }
    const available = new Set(index.keys())
    for (const item of found) {
      const result = resolveImport(item.origin.path, item.specifier, available)
      if ('kind' in result) report(item.origin.path, item.line, result.kind, result.detail)
      else addEdge(item.origin, index.get(result.path)!, 'IMPORTS', item.line, item.column)
    }
    return { nodes: [...prior.nodes, ...nodes], edges: [...prior.edges, ...edges], diagnostics: [...prior.diagnostics, ...diagnostics],
      summary: { ...snapshot, analyzed_files: prior.summary.analyzed_files + files.length,
        node_count: prior.nodes.length + nodes.length, edge_count: prior.edges.length + edges.length,
        diagnostic_count: prior.summary.diagnostic_count + diagnosticCount, supported_relationships: ['CONTAINS', 'IMPORTS'] } }
  } finally { parser.delete() }
}
