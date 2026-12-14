import { Language, Parser, type Node } from 'web-tree-sitter'
import runtime from 'web-tree-sitter/tree-sitter.wasm?url'
import cWasm from 'tree-sitter-c/tree-sitter-c.wasm?url'
import cppWasm from 'tree-sitter-cpp/tree-sitter-cpp.wasm?url'
import { cDialect, graphLimits, type AnalysisBudget, type BrowserAnalysis, type DiagnosticKind } from './browserAnalysis'
import type { GraphNode } from './contracts'
import type { ImportedSnapshot } from './githubImport'
import { sourceLines } from './validation'

type IncludeMatch = { path: string } | { kind: DiagnosticKind; detail: string }
const callable = new Set(['function_definition', 'declaration', 'field_declaration'])
const types = new Set(['struct_specifier', 'class_specifier'])
const containers = new Set(['translation_unit', 'declaration_list', 'field_declaration_list'])
const conditionals = new Set(['preproc_if', 'preproc_ifdef', 'preproc_elif', 'preproc_elifdef', 'preproc_else'])

function matchInclude(origin: string, spelling: string, retained: ReadonlyMap<string, GraphNode>): IncludeMatch {
  if (!spelling || /[\\:\r\n]/.test(spelling) || spelling.startsWith('/') || spelling.includes('//')) {
    return { kind: 'unsupported', detail: 'Unsupported quoted include path: ' + spelling }
  }
  const parts = origin.split('/').slice(0, -1)
  for (const part of spelling.split('/')) {
    if (part === '..') {
      if (!parts.length) return { kind: 'unsupported', detail: 'Include leaves the repository: ' + spelling }
      parts.pop()
    } else if (part !== '.') parts.push(part)
  }
  const path = parts.join('/')
  if (retained.has(path)) return { path }
  // Other locations might require search-path flags. They are useful only as diagnostics.
  const suffix = spelling.replace(/^\.\//, '')
  const alternate = [...retained.keys()].filter(candidate => candidate === suffix || candidate.endsWith('/' + suffix))
  if (alternate.length > 1) return { kind: 'ambiguous', detail: 'Multiple possible headers outside the including directory: ' + spelling }
  return { kind: 'unresolved', detail: 'No exact source-relative match among saved files: ' + spelling }
}

function functionName(declarator: Node, visit: () => void): string | undefined {
  let current: Node | null | undefined = declarator
  let operator = ''
  while (current) {
    visit()
    if (['identifier', 'field_identifier', 'destructor_name', 'qualified_identifier'].includes(current.type)) {
      return operator === 'function_declarator' ? current.text : undefined
    }
    if (current.type === 'parenthesized_declarator') {
      current = current.namedChildren.find(child => child !== null && !child.isExtra)
      continue
    }
    if (!['function_declarator', 'pointer_declarator', 'reference_declarator', 'array_declarator'].includes(current.type)) return
    operator = current.type
    current = current.childForFieldName('declarator') ??
      (operator === 'reference_declarator' ? current.namedChildren.find(child => child !== null && !child.isExtra) : undefined)
  }
}

export async function analyzeC(input: ImportedSnapshot, budget: AnalysisBudget, prior: BrowserAnalysis) {
  await Parser.init({ locateFile: () => runtime })
  const grammars = new Map<'c' | 'cpp', Language>()
  const parser = new Parser()
  try {
    return await analyzeCFiles(parser, async dialect => {
      let grammar = grammars.get(dialect)
      if (!grammar) {
        grammar = await Language.load(dialect === 'c' ? cWasm : cppWasm)
        grammars.set(dialect, grammar)
      }
      return grammar
    }, input, budget, prior)
  } finally { parser.delete() }
}

export async function analyzeCFiles(parser: Parser, language: (dialect: 'c' | 'cpp') => Promise<Language>,
  input: ImportedSnapshot, budget: AnalysisBudget, prior: BrowserAnalysis): Promise<BrowserAnalysis> {
  const files = Object.entries(input.files).sort(([a], [b]) => a < b ? -1 : 1)
  const nodes = [...prior.nodes]
  const edges = [...prior.edges]
  const diagnostics = [...prior.diagnostics]
  const retained = new Map<string, GraphNode>()
  const includes: { source: GraphNode; spelling: string; line: number; column: number }[] = []
  const snapshot = input.snapshot
  let diagnosticCount = prior.summary.diagnostic_count

  function visit() {
    if (++budget.visits > graphLimits.visits) throw Error('The project exceeds the browser syntax analysis limit.')
  }
  function report(source: GraphNode, line: number, kind: DiagnosticKind, detail: string) {
    diagnosticCount++
    if (diagnostics.length < graphLimits.diagnostics) diagnostics.push({ path: source.path, line, kind, detail: detail.slice(0, 180) })
  }
  function node(path: string, kind: GraphNode['kind'], name: string, start: number | null, end: number | null): GraphNode {
    if (nodes.length >= graphLimits.nodes || name.length > 1024) throw Error('The project exceeds the browser graph size limit.')
    const entry = { id: '00000000-0000-4000-8000-' + String(nodes.length + 1).padStart(12, '0'),
      snapshot_id: snapshot.snapshot_id, path, kind, qualified_name: name, start_line: start, end_line: end, is_async: false }
    nodes.push(entry)
    return entry
  }
  function edge(source: GraphNode, target: GraphNode, relationship: 'CONTAINS' | 'IMPORTS', line: number, column: number | null = null) {
    if (edges.length >= graphLimits.edges) throw Error('The project exceeds the browser relationship limit.')
    edges.push({ id: 'browser-edge-' + edges.length, snapshot_id: snapshot.snapshot_id, source_id: source.id,
      target_id: target.id, relationship, line, column,
      provenance: relationship === 'IMPORTS' ? 'Exact quoted source-relative include in saved files' : 'Declaration in stored source' })
  }

  for (const [path, file] of files) {
    const dialect = cDialect(path)
    const lines = sourceLines(file.text).length
    const source = node(path, 'module', path, lines ? 1 : null, lines || null)
    retained.set(path, source)
    const normalized = file.text.replace(/\r\n?/g, '\n')
    // The grammar requires a newline after a final preprocessor directive.
    const text = normalized && !/[\n\\]$/.test(normalized) ? normalized + '\n' : normalized
    parser.setLanguage(await language(dialect === 'c' ? 'c' : 'cpp'))
    let tree = parser.parse(text)
    if (dialect === 'header' && tree?.rootNode.hasError) {
      tree.delete()
      parser.setLanguage(await language('c'))
      tree = parser.parse(text)
    }
    if (!tree) throw Error('The native source parser did not return a syntax tree.')
    try {
      if (tree.rootNode.hasError) {
        let error = tree.rootNode
        while (!error.isError && !error.isMissing) {
          visit()
          const child = error.children.find(candidate => candidate?.hasError || candidate?.isMissing)
          if (!child) break
          error = child
        }
        report(source, Math.min(Math.max(1, lines), error.startPosition.row + 1), 'syntax',
          'The C/C++ grammar could not parse this file as written. Source is still readable.')
        continue
      }
      const pending: { syntax: Node; parent: GraphNode; prefix: string; conditional: boolean; templateLine?: number }[] =
        [{ syntax: tree.rootNode, parent: source, prefix: '', conditional: false }]
      while (pending.length) {
        visit()
        const { syntax, parent, prefix, conditional, templateLine } = pending.pop()!
        const line = syntax.startPosition.row + 1
        const children = (members: (Node | null)[], owner = parent, scope = prefix, gated = conditional, anchor?: number) => {
          if (members.length + pending.length + budget.visits > graphLimits.visits) throw Error('The project exceeds the browser syntax analysis limit.')
          for (let index = members.length - 1; index >= 0; index--) {
            const member = members[index]
            if (member && !member.isExtra) pending.push({
              syntax: member, parent: owner, prefix: scope, conditional: gated, templateLine: anchor,
            })
          }
        }
        const declare = (kind: GraphNode['kind'], name: string) => {
          const qualified = prefix ? prefix + '::' + name : name
          const position = syntax.endPosition
          const end = Math.max(line, Math.min(lines, position.row + (position.column ? 1 : 0)))
          const start = templateLine ?? line
          const child = node(path, kind, qualified, start, end)
          edge(parent, child, 'CONTAINS', start)
          return child
        }
        if (syntax.type === 'preproc_include') {
          const literal = syntax.childForFieldName('path')
          if (literal?.type === 'system_lib_string') report(source, line, 'external', 'System include: ' + literal.text)
          else if (literal?.type !== 'string_literal' || !/^"[^"\\\r\n]+"$/.test(literal.text)) {
            report(source, line, 'unsupported', 'Macro-based, escaped or unsupported include.')
          } else if (conditional) report(source, line, 'unsupported', 'Quoted include under conditional preprocessing.')
          else includes.push({ source, spelling: literal.text.slice(1, -1), line, column: syntax.startPosition.column })
        } else if (conditionals.has(syntax.type)) children(syntax.namedChildren, parent, prefix, true)
        else if (syntax.type === 'template_declaration') children(syntax.namedChildren, parent, prefix, conditional, templateLine ?? line)
        else if (containers.has(syntax.type)) children(syntax.namedChildren)
        else if (syntax.type === 'linkage_specification') children([syntax.childForFieldName('body')])
        else if (types.has(syntax.type) || syntax.type === 'namespace_definition') {
          const body = syntax.childForFieldName('body')
          if (!body) continue
          const name = syntax.childForFieldName('name')?.text
          const namespace = syntax.type === 'namespace_definition'
          if (!name && !namespace) continue
          const owner = declare(namespace ? 'module' : 'class', name ?? '(anonymous namespace)')
          children([body], owner, owner.qualified_name)
        } else if (callable.has(syntax.type) || syntax.type === 'type_definition') {
          const declaredType = syntax.childForFieldName('type')
          if (declaredType && types.has(declaredType.type)) children([declaredType], parent, prefix, conditional, templateLine)
          if (syntax.type === 'type_definition') continue
          for (const declarator of syntax.childrenForFieldName('declarator')) {
            if (!declarator) continue
            const name = functionName(declarator, visit)
            if (name) declare(parent.kind === 'class' ? 'method' : 'function', name)
          }
        }
      }
    } finally { tree.delete() }
  }

  for (const { source, spelling, line, column } of includes) {
    const match = matchInclude(source.path, spelling, retained)
    if ('kind' in match) report(source, line, match.kind, match.detail)
    else edge(source, retained.get(match.path)!, 'IMPORTS', line, column)
  }
  return { nodes, edges, diagnostics, summary: { ...snapshot, analyzed_files: prior.summary.analyzed_files + files.length,
    node_count: nodes.length, edge_count: edges.length, diagnostic_count: diagnosticCount, supported_relationships: ['CONTAINS', 'IMPORTS'] } }
}
