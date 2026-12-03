import { expect, test } from 'vitest'
import type { Understanding } from '../api/contracts'
import { learningPath, sourceCitation } from './learningPath'

const snapshot: Understanding = {
  snapshot_id: 'snapshot', repository: 'sample/project', commit_sha: 'a'.repeat(40),
  files: ['pkg/a.py', 'pkg/b.py'], file_count: 2, node_count: 2, edge_count: 1,
  diagnostics: 0, symbols: [], imports: [], descriptions: [], sampled_files: 2,
  entry_candidates: [{ path: 'pkg/b.py', line: 1 }],
  relationships: [{ path: 'pkg/a.py', line: 7, source: 'pkg.a', target: 'pkg.b', relationship: 'IMPORTS' }],
}

test('orders lessons and prioritizes entry files without duplicating reading paths', () => {
  const path = learningPath(snapshot)
  expect(path.map((lesson) => lesson.id)).toEqual([
    'overview', 'architecture', 'entry', 'dependencies', 'files', 'symbols', 'flow',
  ])
  expect(path.find((lesson) => lesson.id === 'files')?.evidence.map((entry) => entry.path))
    .toEqual(['pkg/b.py', 'pkg/a.py'])
  expect(path.at(-1)?.inference).toBe(true)
  expect(path.at(-1)?.evidence[0]).toMatchObject({ path: 'pkg/a.py', line: 7 })
  expect(path.find((lesson) => lesson.id === 'symbols')?.evidence).toEqual([])
})

test('preserves the path and line when encoding a source citation', () => {
  const url = new URL(sourceCitation(snapshot.snapshot_id, { path: 'pkg/R&D #1.py', line: 7 }), 'https://example.test')
  expect(url.pathname).toBe('/snapshots/snapshot/source')
  expect(url.searchParams.get('path')).toBe('pkg/R&D #1.py')
  expect(url.searchParams.get('line')).toBe('7')
})
