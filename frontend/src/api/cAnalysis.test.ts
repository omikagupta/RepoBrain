// @vitest-environment node
import { readFileSync } from 'node:fs'
import { beforeAll, expect, it } from 'vitest'
import { Language, Parser } from 'web-tree-sitter'
import type { BrowserAnalysis } from './browserAnalysis'
import { analyzeCFiles } from './cAnalysis'

const snapshot = { snapshot_id: '00000000-0000-4000-8000-000000000001',
  repository: 'Example/Native', commit_sha: 'a'.repeat(40) }
const grammars = new Map<'c' | 'cpp', Language>()

beforeAll(async () => {
  await Parser.init()
  for (const dialect of ['c', 'cpp'] as const) {
    const name = 'tree-sitter-' + dialect
    grammars.set(dialect, await Language.load(readFileSync('node_modules/' + name + '/' + name + '.wasm')))
  }
})

async function analyze(sources: Record<string, string>, visits = 0) {
  const parser = new Parser()
  const prior: BrowserAnalysis = { nodes: [], edges: [], diagnostics: [], summary: { ...snapshot,
    analyzed_files: 0, diagnostic_count: 0, node_count: 0, edge_count: 0, supported_relationships: [] } }
  try {
    return await analyzeCFiles(parser, async dialect => grammars.get(dialect)!, {
      snapshot, files: Object.fromEntries(Object.entries(sources).map(([path, text]) => [path, { text, sha256: 'b'.repeat(64) }])),
      license: { id: 'MIT', path: 'LICENSE', text: '' }, entries: Object.keys(sources).length, bytes: 0, skipped: {},
    }, { visits }, prior)
  } finally { parser.delete() }
}

it('extracts lexical C and C++ declarations with original line spans and skips function-pointer variables', async () => {
  const result = await analyze({
    'plain.c': ['typedef struct Point { int x; } Point;', 'int (*callback)(int);', 'int *address(int x);',
      'int run(void) {', '  return 0;', '}'].join('\r'),
    'scope.cxx': ['namespace app::detail {', '  struct Box {', '    Box();', '    ~Box();', '    void draw() {}',
      '    int (*callback)(int);', '  };', '  class Widget {};', '  void Box::draw() {}', '}'].join('\r\n'),
    'fallback.h': 'struct COnly { int class; };',
  })
  expect(result.diagnostics).toEqual([])
  const symbols = result.nodes.filter(({ kind, path, qualified_name }) => kind !== 'module' || path !== qualified_name)
  expect(symbols.map(({ kind, qualified_name, start_line, end_line }) => [kind, qualified_name, start_line, end_line])).toEqual([
    ['class', 'COnly', 1, 1], ['class', 'Point', 1, 1], ['function', 'address', 3, 3],
    ['function', 'run', 4, 6], ['module', 'app::detail', 1, 10], ['class', 'app::detail::Box', 2, 7],
    ['method', 'app::detail::Box::Box', 3, 3], ['method', 'app::detail::Box::~Box', 4, 4],
    ['method', 'app::detail::Box::draw', 5, 5], ['class', 'app::detail::Widget', 8, 8],
    ['function', 'app::detail::Box::draw', 9, 9],
  ])
  expect(result.edges.every(edge => edge.relationship === 'CONTAINS')).toBe(true)
})

it('links exact local quoted includes and diagnoses system, missing, ambiguous, conditional and macro includes', async () => {
  const result = await analyze({
    'src/main.cc': ['#include "../shared/local.hpp"', '#include "nested/exact.hh"', '#include "only-elsewhere.h"',
      '#include "dup.h"', '#include <system.h>', '#include HEADER_FILE', '#if BUILD_FLAG',
      '#include "../shared/local.hpp"', '#endif', '#include "../../escape.hh"'].join('\n'),
    'shared/local.hpp': 'struct Local {};',
    'src/nested/exact.hh': 'class Exact {};',
    'a/dup.h': '', 'b/dup.h': '', 'other/only-elsewhere.h': '',
    'broken.cpp': 'class Broken {\n  int run( ;\n};',
  })
  const imports = result.edges.filter(edge => edge.relationship === 'IMPORTS')
  expect(imports.map(edge => [edge.line, result.nodes.find(node => node.id === edge.target_id)?.path]))
    .toEqual([[1, 'shared/local.hpp'], [2, 'src/nested/exact.hh']])
  expect(result.diagnostics.map(({ path, kind, line }) => [path, kind, line])).toEqual([
    ['broken.cpp', 'syntax', 2], ['src/main.cc', 'external', 5], ['src/main.cc', 'unsupported', 6],
    ['src/main.cc', 'unsupported', 8], ['src/main.cc', 'unresolved', 3], ['src/main.cc', 'ambiguous', 4],
    ['src/main.cc', 'unsupported', 10],
  ])
})

it('uses the shared syntax-work budget', async () => {
  await expect(analyze({ 'main.c': 'int main(void) { return 0; }' }, 150_000)).rejects.toThrow('syntax analysis limit')
})

it('includes template headers in class and function citations while preserving member lines', async () => {
  const result = await analyze({ 'kit.hpp': [
    'namespace kit {',
    'template<class T>',
    'struct Box {',
    '  T get() const;',
    '};',
    'template<class T>',
    'T identity(T value) { return value; }',
    '}',
  ].join('\r\n') })
  expect(result.diagnostics).toEqual([])
  expect(result.nodes.map(({ qualified_name, start_line, end_line }) => [qualified_name, start_line, end_line]))
    .toEqual([['kit.hpp', 1, 8], ['kit', 1, 8], ['kit::Box', 2, 5],
      ['kit::Box::get', 4, 4], ['kit::identity', 6, 7]])
  expect(result.edges.map(edge => edge.line)).toEqual([1, 2, 4, 6])
})

it('locates unsupported preprocessor syntax without publishing recovered definitions or includes', async () => {
  const result = await analyze({
    'example.hpp': ['#include "safe.h"', 'struct Prior {};', '#if __has_include(<optional>)',
      '#include <optional>', '#endif', 'struct Later {};'].join('\n'),
    'safe.h': 'void safe(void);',
  })
  const nodes = result.nodes.filter(node => node.path === 'example.hpp')
  expect(nodes).toEqual([expect.objectContaining({ kind: 'module' })])
  expect(result.edges.some(edge => edge.source_id === nodes[0].id)).toBe(false)
  expect(result.diagnostics).toEqual([expect.objectContaining({
    path: 'example.hpp', kind: 'syntax', line: 3, detail: expect.stringContaining('grammar could not parse'),
  })])
})
