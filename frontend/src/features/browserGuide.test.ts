import { expect, it } from 'vitest'
import type { BrowserSnapshot } from '../api/browserAnalysis'
import type { GraphNode } from '../api/contracts'
import { browserGuide } from './browserGuide'

const snapshot = { snapshot_id: 'example-snapshot', repository: 'example/repository', commit_sha: 'a'.repeat(40) }
const file = { text: 'source', sha256: 'b'.repeat(64) }

function node(id: string, path: string, kind: GraphNode['kind'] = 'module', start_line = 1): GraphNode {
  return { id, path, kind, start_line, end_line: start_line, snapshot_id: snapshot.snapshot_id, qualified_name: id, is_async: false }
}

function fixture(paths: string[], nodes: GraphNode[] = []): Pick<BrowserSnapshot, 'files' | 'analysis'> {
  return {
    files: Object.fromEntries(paths.map(path => [path, file])),
    analysis: { nodes, edges: [], diagnostics: [], summary: { ...snapshot, analyzed_files: paths.length,
      diagnostic_count: 0, node_count: nodes.length, edge_count: 0, supported_relationships: ['IMPORTS', 'CONTAINS'] } },
  }
}

it('prefers real saved-file connections and counts distinct files, without promoting tests to entry points', () => {
  const data = fixture(['a/main.py', 'src/core.py', 'src/lib.py', 'tests/example.py'], [
    node('main', 'a/main.py'), node('core', 'src/core.py'), node('core.run', 'src/core.py', 'function', 4),
    node('lib', 'src/lib.py'), node('test', 'tests/example.py'),
  ])
  for (const [source_id, target_id] of [['core', 'lib'], ['core', 'lib'], ['test', 'main'], ['test', 'core'], ['test', 'lib']]) {
    data.analysis.edges.push({ id: String(data.analysis.edges.length), snapshot_id: snapshot.snapshot_id,
      source_id, target_id, line: 1, column: 0, relationship: 'IMPORTS', provenance: 'local match' })
  }
  const guide = browserGuide(data)
  expect(guide.suggestions.map(item => item.path)).toEqual(['src/core.py', 'src/lib.py', 'a/main.py'])
  expect(guide.suggestions[0]).toMatchObject({ outgoing: 1, incoming: 1, line: 4,
    connection: 'core' })
  expect(guide.suggestions[1].connection).toBe('lib')
  expect(guide.suggestions[2].reason).toContain('filename')
})

it('does not let TypeScript declaration tests or blank conventional files lead the guide', () => {
  const data = fixture(['src/index.test-d.ts', 'src/index.js', 'src/main.js'], [
    node('test', 'src/index.test-d.ts'), node('index', 'src/index.js'),
  ])
  data.files['src/main.js'] = { ...file, text: '\n  ' }
  data.analysis.edges.push({ id: 'edge', snapshot_id: snapshot.snapshot_id, source_id: 'test', target_id: 'index',
    line: 1, column: 0, relationship: 'IMPORTS', provenance: 'local match' })
  expect(browserGuide(data).suggestions.map(item => item.path)).toEqual(['src/index.js', 'src/index.test-d.ts'])
})

it('keeps mixed-language build tooling behind implementation source and headers', () => {
  const paths = ['conanfile.py', 'meson/version.py', 'scripts/main.ts', 'include/widget.hpp']
  expect(browserGuide(fixture(paths)).suggestions[0].path).toBe('include/widget.hpp')
})

it('uses stable path order for equivalent files and omits graph links without a match', () => {
  const first = browserGuide(fixture(['b/index.js', 'a/index.js']))
  const second = browserGuide(fixture(['a/index.js', 'b/index.js']))
  expect(first.suggestions).toEqual(second.suggestions)
  expect(first.suggestions.map(({ path, line, connection }) => [path, line, connection]))
    .toEqual([['a/index.js', 1, null], ['b/index.js', 1, null]])
  expect(browserGuide(fixture([])).suggestions).toEqual([])
})

it('reports only retained language counts and distinguishes capped diagnostics from the total', () => {
  const data = fixture(['Main.java', 'main.c', 'main.cpp', 'native.h', 'view.tsx', 'logic.ts', 'app.jsx', 'tools.py'])
  data.analysis.diagnostics = [
    { kind: 'syntax', path: 'main.cpp', line: 1, detail: 'Parser could not read this file' },
    { kind: 'syntax', path: 'main.cpp', line: 2, detail: 'Another parser issue' },
    { kind: 'ambiguous', path: 'tools.py', line: 1, detail: 'Multiple matches' },
  ]
  data.analysis.summary.diagnostic_count = 12
  expect(browserGuide(data)).toMatchObject({
    languages: [['Java', 1], ['JavaScript', 1], ['TypeScript', 2], ['C', 1], ['C++', 1], ['C/C++ headers', 1], ['Python', 1]],
    diagnostics: [['syntax', 2], ['ambiguous', 1]], shownDiagnostics: 3, diagnosticTotal: 12, syntaxFiles: 1,
  })
})
