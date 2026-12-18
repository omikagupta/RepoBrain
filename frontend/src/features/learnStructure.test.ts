import { expect, test } from 'vitest'
import type { GraphEdge, GraphNode } from '../api/contracts'
import { fileRelationships, folderView, learnEvidenceLimit, learnFileUrl } from './learnStructure'

function node(id: string, path: string, kind: GraphNode['kind'] = 'module', line = 1): GraphNode {
  return { id, path, qualified_name: id, kind, start_line: line, end_line: line + 20, snapshot_id: 'test', is_async: false }
}

function edge(source_id: string, target_id: string, line: number | null, relationship: GraphEdge['relationship'] = 'IMPORTS'): GraphEdge {
  return { id: source_id + ':' + target_id + ':' + line, source_id, target_id, line, relationship,
    snapshot_id: 'test', column: null, provenance: 'fixture' }
}

test('counts only retained files, groups nested directories and orders suggested sibling files first', () => {
  const paths = ['main.py', 'src/tools/entry.ts', 'src/app.py', 'src/api.java', 'src/tools/view.tsx', 'src/util.cpp']
  expect(folderView(paths, '', [])).toEqual({
    folder: '', direct: ['main.py'], retained: 6, languages: ['C++', 'Java', 'Python', 'TypeScript'],
    children: [{ path: 'src', count: 5, languages: ['C++', 'Java', 'Python', 'TypeScript'] }],
  })
  expect(folderView(paths, 'src', ['src/util.cpp']).direct).toEqual(['src/util.cpp', 'src/api.java', 'src/app.py'])
  expect(folderView(paths, 'src/tools', []).direct).toEqual(['src/tools/entry.ts', 'src/tools/view.tsx'])
  expect(folderView(paths, 'src/tool', []).folder).toBe('')
  expect(folderView(['main.py'], '', []).children).toEqual([])
  expect(folderView([], '', []).retained).toBe(0)
})

test('steps through deep paths one level at a time without building a recursive view', () => {
  const folder = Array.from({ length: 120 }, () => 'a').join('/')
  const path = folder + '/main.py'
  expect(folderView([path], '', []).children).toEqual([{ path: 'a', count: 1, languages: ['Python'] }])
  expect(folderView([path], folder, []).direct).toEqual([path])
  expect(learnFileUrl('test', 'a b/a?#.py')).toBe('/snapshots/test/learn?file=a+b%2Fa%3F%23.py')
})

test('uses statement origins and declaration lines, filtering unsupported and unretained matches', () => {
  const files = ['src/main.py', 'src/helpers.py', 'root.py']
  const nodes = [
    node('main', files[0]), node('helpers', files[1]), node('root', files[2]),
    node('make', files[0], 'function', 12), node('unretained', 'src/missing.py'),
  ]
  const edges = [
    edge('main', 'helpers', 4), { ...edge('main', 'helpers', 4), id: 'same-statement' },
    edge('root', 'main', 7), edge('main', 'make', 12, 'CONTAINS'),
    edge('main', 'make', 11, 'CONTAINS'), edge('main', 'unretained', 8), edge('main', 'root', 5, 'IMPORTS_SYMBOL'),
    edge('main', 'root', null), edge('main', 'make', 12, 'CONTAINS'),
  ]
  const view = fileRelationships(files, files[0], nodes, edges)
  expect(view.imports.map(({ direction, source, target, line }) => [direction, source.path, target.path, line])).toEqual([
    ['outgoing', files[0], files[1], 4], ['incoming', files[2], files[0], 7],
  ])
  expect(view.definitions.map(({ id, start_line }) => [id, start_line])).toEqual([['make', 12]])
  expect(fileRelationships(files, files[0], nodes, []).importCount).toBe(0)
  expect(fileRelationships(files, files[0], [], []).module).toBeUndefined()
})

test('returns a bounded preview and the observed total for dense saved graphs', () => {
  const files = ['a.py', 'b.py']
  const count = learnEvidenceLimit + 10
  const edges = Array.from({ length: count }, (_, i) => edge('a', 'b', count - i))
  const view = fileRelationships(files, 'a.py', [node('a', 'a.py'), node('b', 'b.py')], edges)
  expect(view.importCount).toBe(count)
  expect(view.imports.map(item => item.line)).toEqual([1, 2, 3, 4, 5, 6])
})
