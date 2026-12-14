// @vitest-environment node
import { readFileSync } from 'node:fs'
import { beforeAll, expect, it } from 'vitest'
import { Language, Parser } from 'web-tree-sitter'
import type { BrowserAnalysis } from './browserAnalysis'
import { analyzeJavaFiles } from './javaAnalysis'

const snapshot = { snapshot_id: '00000000-0000-4000-8000-000000000001',
  repository: 'Example/Java', commit_sha: 'a'.repeat(40) }
let language: Language

beforeAll(async () => {
  await Parser.init()
  language = await Language.load(readFileSync('node_modules/tree-sitter-java/tree-sitter-java.wasm'))
})

function analyze(sources: Record<string, string>, visits = 0) {
  const parser = new Parser()
  const prior: BrowserAnalysis = { nodes: [], edges: [], diagnostics: [], summary: { ...snapshot,
    analyzed_files: 0, diagnostic_count: 0, node_count: 0, edge_count: 0, supported_relationships: [] } }
  try {
    parser.setLanguage(language)
    return analyzeJavaFiles(parser, { snapshot, files: Object.fromEntries(Object.entries(sources).map(([path, text]) =>
      [path, { text, sha256: 'b'.repeat(64) }])), license: { id: 'MIT', path: 'LICENSE', text: '' },
      entries: Object.keys(sources).length, bytes: 0, skipped: {} }, { visits }, prior)
  } finally { parser.delete() }
}

it('extracts declared packages, type variants and member spans without descending into executable bodies', () => {
  const result = analyze({ 'UnrelatedDirectory/Models.java': [
    'package demo /* comment */ . models;',
    'class Box {',
    '  Box() {}',
    '  void make() { class Local {} }',
    '}',
    'interface Contract {',
    '  void run();',
    '}',
    'enum Mode { ON;',
    '  int code() { return 1; }',
    '}',
    'record Shape(int size) {',
    '  Shape {',
    '    if (size < 0) throw new IllegalArgumentException();',
    '  }',
    '  class Member {}',
    '}',
  ].join('\r\n') })
  expect(result.nodes.map(({ kind, qualified_name, start_line, end_line }) => [kind, qualified_name, start_line, end_line]))
    .toEqual([
      ['module', 'demo.models.Models.java', 1, 17],
      ['class', 'demo.models.Box', 2, 5],
      ['method', 'demo.models.Box.Box', 3, 3],
      ['method', 'demo.models.Box.make', 4, 4],
      ['class', 'demo.models.Contract', 6, 8],
      ['method', 'demo.models.Contract.run', 7, 7],
      ['class', 'demo.models.Mode', 9, 11],
      ['method', 'demo.models.Mode.code', 10, 10],
      ['class', 'demo.models.Shape', 12, 17],
      ['method', 'demo.models.Shape.Shape', 13, 15],
      ['class', 'demo.models.Shape.Member', 16, 16],
    ])
  expect(result.edges).toHaveLength(10)
})

it('resolves only exact, unique top-level declarations in saved Java files', () => {
  const result = analyze({
    'app/Main.java': ['package app;', 'import lib /* comment */ . Thing;', 'import lib.Duplicate;', 'import lib.Missing;',
      'import static lib.Thing.FIELD;', 'import lib.*;', 'import lib.Thing.Nested;', 'import lib.Broken;',
      'class Main {}'].join('\n'),
    'arbitrary/source/Names.java': 'package lib; public class Thing { static class Nested {} } class Duplicate {}',
    'other/Duplicate.java': 'package lib; class Duplicate {}',
    'lib/Missing.java': 'package different; class Missing {}',
    'lib/Broken.java': 'package lib; class Broken { void bad( }',
    'module-info.java': 'module app { requires java.sql; }',
  })
  const imports = result.edges.filter(edge => edge.relationship === 'IMPORTS')
  expect(imports).toEqual([expect.objectContaining({ line: 2, column: 0 })])
  expect(result.nodes.find(node => node.id === imports[0].target_id)?.path).toBe('arbitrary/source/Names.java')
  expect(result.diagnostics.map(({ path, kind, line }) => [path, kind, line])).toEqual([
    ['app/Main.java', 'unsupported', 5], ['app/Main.java', 'unsupported', 6],
    ['lib/Broken.java', 'syntax', 1], ['module-info.java', 'unsupported', 1],
    ['app/Main.java', 'ambiguous', 3], ['app/Main.java', 'unresolved', 4],
    ['app/Main.java', 'unsupported', 7], ['app/Main.java', 'unresolved', 8],
  ])
})

it('shares the syntax budget with preceding language analyzers', () => {
  expect(() => analyze({ 'Main.java': 'class Main {}' }, 150_000)).toThrow('syntax analysis limit')
})

it('retains annotated declarations without interpreting annotation use, inheritance or calls', () => {
  const result = analyze({
    'PackageInfo.java': '@Deprecated\rpackage lib;\rpublic class Target {}',
    'Use.java': 'package app;\rimport lib.Target;\rimport lib.Marker;\r' +
      '@Deprecated\rclass Use extends Target {\r  @Override\r  public String toString() { return super.toString(); }\r}',
    'Marker.java': 'package lib; public @interface Marker {}',
  })
  const imports = result.edges.filter(edge => edge.relationship === 'IMPORTS')
  expect(imports).toEqual([expect.objectContaining({ line: 2 })])
  expect(result.nodes).toEqual(expect.arrayContaining([
    expect.objectContaining({ qualified_name: 'lib.Target', start_line: 3 }),
    expect.objectContaining({ qualified_name: 'app.Use', start_line: 4 }),
    expect.objectContaining({ qualified_name: 'app.Use.toString', start_line: 6, end_line: 7 }),
  ]))
  expect(result.diagnostics).toEqual(expect.arrayContaining([
    expect.objectContaining({ path: 'Marker.java', kind: 'unsupported', line: 1 }),
    expect.objectContaining({ path: 'Use.java', kind: 'unsupported', line: 3 }),
  ]))
  expect(new Set(result.edges.map(edge => edge.relationship))).toEqual(new Set(['CONTAINS', 'IMPORTS']))
})

it('does not index Java snippets or declarations out of compilation-unit order', () => {
  const result = analyze({
    'Consumer.java': 'import lib.Late;\nclass Consumer {}',
    'Late.java': 'class Late {}\npackage lib;',
    'LateImport.java': 'class LateImport {}\nimport lib.Target;',
    'Snippet.java': 'import lib.Target;\nSystem.out.println("hello");',
    'Target.java': 'package lib; public class Target {}',
    'Malformed.java': 'package lib;\nclass Malformed {\n  void bad(#) {}\n}',
  })
  expect(result.edges.filter(edge => edge.relationship === 'IMPORTS')).toEqual([])
  for (const [path, line] of [['Late.java', 2], ['LateImport.java', 2], ['Snippet.java', 2], ['Malformed.java', 3]]) {
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ path, kind: 'syntax', line }))
    expect(result.nodes.filter(node => node.path === path)).toEqual([expect.objectContaining({ kind: 'module' })])
  }
})
