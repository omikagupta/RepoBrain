import { Language, Parser, type Node } from 'web-tree-sitter'
import runtime from 'web-tree-sitter/tree-sitter.wasm?url'
import java from 'tree-sitter-java/tree-sitter-java.wasm?url'
import { graphLimits, type AnalysisBudget, type BrowserAnalysis, type DiagnosticKind } from './browserAnalysis'
import type { GraphNode } from './contracts'
import type { ImportedSnapshot } from './githubImport'
import { sourceLines } from './validation'

const types = new Set(['class_declaration', 'interface_declaration', 'enum_declaration', 'record_declaration'])
const methods = new Set(['method_declaration', 'constructor_declaration', 'compact_constructor_declaration'])
const relationshipTypes = ['CONTAINS', 'IMPORTS'] as const

function invalidTopLevel(nodes: Node[]) {
  // The grammar also accepts snippets and does not enforce declaration order.
  let stage = 0
  let hasPackage = false
  let module = false
  for (const node of nodes) {
    if (node.isExtra) continue
    if (node.type === 'package_declaration' && stage === 0) {
      stage = 1
      hasPackage = true
    }
    else if (node.type === 'import_declaration' && stage <= 2) stage = 2
    else if (node.type === 'module_declaration' && stage <= 2 && !hasPackage) {
      stage = 3
      module = true
    } else if (!module && (types.has(node.type) || node.type === 'annotation_type_declaration')) stage = 3
    else return node
  }
}

function firstSyntaxLine(root: Node, lines: number, budget: AnalysisBudget) {
  let node = root
  while (!node.isError && !node.isMissing) {
    if (++budget.visits > graphLimits.visits) throw Error('The project exceeds the browser syntax analysis limit.')
    const child = node.children.find(candidate => candidate?.hasError || candidate?.isMissing)
    if (!child) break
    node = child
  }
  return Math.min(Math.max(1, lines), node.startPosition.row + 1)
}

function qualifiedName(declaration: Node): string | undefined {
  const parts: string[] = []
  let name = declaration.namedChildren.find(child => child?.type === 'identifier' || child?.type === 'scoped_identifier')
  let length = 0
  while (name) {
    const part = name.type === 'identifier' ? name.text : name.childForFieldName('name')?.text
    if (!part) return
    length += part.length + 1
    if (length > 1024) return
    parts.push(part)
    if (name.type === 'identifier') return parts.reverse().join('.')
    name = name.childForFieldName('scope')
  }
}

export async function analyzeJava(input: ImportedSnapshot, budget: AnalysisBudget, prior: BrowserAnalysis): Promise<BrowserAnalysis> {
  await Parser.init({ locateFile: () => runtime })
  const language = await Language.load(java)
  const parser = new Parser()
  try {
    parser.setLanguage(language)
    return analyzeJavaFiles(parser, input, budget, prior)
  } finally { parser.delete() }
}

export function analyzeJavaFiles(parser: Parser, input: ImportedSnapshot, budget: AnalysisBudget, prior: BrowserAnalysis): BrowserAnalysis {
  const files = Object.entries(input.files).sort(([a], [b]) => a < b ? -1 : 1)
  const nodes = [...prior.nodes]
  const edges = [...prior.edges]
  const diagnostics = [...prior.diagnostics]
  const declarations = new Map<string, { module: GraphNode; topLevel: boolean }[]>()
  const imports: { module: GraphNode; name: string; line: number; column: number }[] = []
  const snapshot = input.snapshot
  let diagnosticCount = prior.summary.diagnostic_count

  function report(module: GraphNode, line: number, kind: DiagnosticKind, detail: string) {
    diagnosticCount++
    if (diagnostics.length < graphLimits.diagnostics) diagnostics.push({ path: module.path, line, kind, detail: detail.slice(0, 180) })
  }

  function addNode(path: string, kind: GraphNode['kind'], name: string, start: number | null, end: number | null) {
    if (nodes.length >= graphLimits.nodes || name.length > 1024) throw Error('The project exceeds the browser graph size limit.')
    const node: GraphNode = { id: '00000000-0000-4000-8000-' + String(nodes.length + 1).padStart(12, '0'),
      snapshot_id: snapshot.snapshot_id, path, kind, qualified_name: name, start_line: start, end_line: end, is_async: false }
    nodes.push(node)
    return node
  }

  function addEdge(source: GraphNode, target: GraphNode, relationship: typeof relationshipTypes[number], line: number, column: number | null) {
    if (edges.length >= graphLimits.edges) throw Error('The project exceeds the browser relationship limit.')
    edges.push({ id: 'browser-edge-' + edges.length, snapshot_id: snapshot.snapshot_id, source_id: source.id,
      target_id: target.id, relationship, line, column,
      provenance: relationship === 'IMPORTS' ? 'Matched explicit Java type import in saved source' : 'Definition in stored source' })
  }

  for (const [path, file] of files) {
    const lines = sourceLines(file.text).length
    const tree = parser.parse(file.text.replace(/\r\n?/g, '\n'))
    if (!tree) throw Error('The Java parser did not return a syntax tree.')
    try {
      const root = tree.rootNode
      const topLevel = root.hasError ? [] : root.namedChildren.filter(node => node !== null)
      const invalid = invalidTopLevel(topLevel)
      const packages = topLevel.filter(node => node.type === 'package_declaration')
      const packageName = !invalid && packages.length === 1 ? qualifiedName(packages[0]) : undefined
      const module = addNode(path, 'module', packageName ? packageName + '.' + path.split('/').at(-1) : path,
        lines ? 1 : null, lines || null)
      if (root.hasError || invalid) {
        const line = invalid ? invalid.startPosition.row + 1 : firstSyntaxLine(root, lines, budget)
        report(module, line, 'syntax', 'Syntax errors or unsupported top-level Java syntax. This file remains readable.')
        continue
      }
      if (packages.length && !packageName) {
        report(module, packages[0].startPosition.row + 1, 'unsupported', 'Package declaration could not be identified uniquely.')
        continue
      }
      const pending = topLevel.reverse().map(syntax => ({ syntax, parent: module, prefix: packageName }))
      while (pending.length) {
        if (++budget.visits > graphLimits.visits) throw Error('The project exceeds the browser syntax analysis limit.')
        const { syntax, parent, prefix } = pending.pop()!
        const line = syntax.startPosition.row + 1
        if (syntax.type === 'import_declaration') {
          if (syntax.children.some(child => child?.type === 'static' || child?.type === 'asterisk')) {
            report(module, line, 'unsupported', 'Static and wildcard Java imports are outside this analysis.')
            continue
          }
          const name = qualifiedName(syntax)
          if (name?.includes('.')) imports.push({ module, name, line, column: syntax.startPosition.column })
          else report(module, line, 'unsupported', 'Expected a fully qualified Java type import.')
          continue
        }
        if (syntax.type === 'module_declaration') {
          report(module, line, 'unsupported', 'Java module directives are outside this analysis.')
          continue
        }
        const namedType = types.has(syntax.type)
        const annotationType = syntax.type === 'annotation_type_declaration'
        if (!namedType && !annotationType && (parent === module || !methods.has(syntax.type))) continue
        const name = syntax.childForFieldName('name')?.text
        if (!name) continue
        const qualified = prefix ? prefix + '.' + name : name
        if ((namedType || annotationType) && qualified.length <= 1024) {
          const match = { module, topLevel: parent === module && namedType }
          const existing = declarations.get(qualified)
          if (existing) existing.push(match)
          else declarations.set(qualified, [match])
        }
        if (annotationType) {
          report(module, line, 'unsupported', 'Annotation type declarations are outside this analysis.')
          continue
        }
        const position = syntax.endPosition
        const end = Math.max(line, Math.min(lines, position.row + (position.column ? 1 : 0)))
        const symbol = addNode(path, namedType ? 'class' : 'method', qualified, line, end)
        addEdge(parent, symbol, 'CONTAINS', line, null)
        if (namedType) {
          const members = (syntax.childForFieldName('body')?.namedChildren ?? []).flatMap(child =>
            child?.type === 'enum_body_declarations' ? child.namedChildren : [child])
          for (const member of members.reverse()) {
            if (member) pending.push({ syntax: member, parent: symbol, prefix: qualified })
          }
        }
      }
    } finally { tree.delete() }
  }

  for (const { module, name, line, column } of imports) {
    const targets = declarations.get(name)
    if (!targets?.length) report(module, line, 'unresolved', 'No exact Java type in this snapshot: ' + name)
    else if (targets.length > 1) report(module, line, 'ambiguous', 'Multiple Java declarations match: ' + name)
    else if (!targets[0].topLevel) report(module, line, 'unsupported', 'Import targets a nested or annotation type: ' + name)
    else if (targets[0].module !== module) addEdge(module, targets[0].module, 'IMPORTS', line, column)
  }

  return { nodes, edges, diagnostics, summary: { ...snapshot, analyzed_files: prior.summary.analyzed_files + files.length,
    node_count: nodes.length, edge_count: edges.length, diagnostic_count: diagnosticCount,
    supported_relationships: [...relationshipTypes] } }
}
