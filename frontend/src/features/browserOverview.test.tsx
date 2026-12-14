import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it } from 'vitest'
import { browserProfile, type BrowserSnapshot } from '../api/browserAnalysis'
import { BrowserOverview } from './browserOverview'

function overview(direction: 'incoming' | 'outgoing' | 'empty') {
  const identity = { snapshot_id: 'example', repository: 'example/repo', commit_sha: 'a'.repeat(40) }
  const files = Object.fromEntries(['src/start.py', 'tests/test_start.py']
    .map(path => [path, { text: 'data', sha256: 'b'.repeat(64) }]))
  const snapshot: BrowserSnapshot = { snapshot: identity, ...browserProfile(files), key: 'example', files, bytes: 8, entries: 3,
    skipped: {}, license: { id: 'MIT', path: 'LICENSE', text: 'MIT' },
    analysis: { nodes: [], edges: [], diagnostics: [], summary: { ...identity, analyzed_files: 2, node_count: 2,
      edge_count: direction === 'empty' ? 0 : 1, diagnostic_count: 0, supported_relationships: ['IMPORTS'] } } }
  for (const [index, path] of Object.keys(files).entries()) {
    snapshot.analysis.nodes.push({ id: String(index + 1), path, kind: 'module', qualified_name: path, snapshot_id: 'example',
      start_line: 1, end_line: 1, is_async: false })
  }
  if (direction !== 'empty') snapshot.analysis.edges.push({ id: 'edge', snapshot_id: 'example', relationship: 'IMPORTS',
    source_id: direction === 'incoming' ? '2' : '1', target_id: direction === 'incoming' ? '1' : '2',
    provenance: 'local import', line: 1, column: 0 })
  render(<MemoryRouter><BrowserOverview snapshot={snapshot} /></MemoryRouter>)
}

it.each([
  ['incoming', 'from other saved files into'],
  ['outgoing', 'from src/start.py'],
] as const)('focuses and labels the starting file for an %s-only relationship', (direction, phrasing) => {
  overview(direction)
  const guide = screen.getByRole('region', { name: 'Understand this repository' })
  expect(guide).toHaveTextContent(phrasing)
  expect(screen.getByRole('link', { name: 'Start reading' })).toHaveAttribute('href', '/snapshots/example/source?path=src%2Fstart.py&line=1')
  expect(screen.getByRole('link', { name: 'See connections' })).toHaveAttribute('href',
    '/snapshots/example/graph?file=src%2Fstart.py&node=1&direction=' + direction)
})

it('keeps the sparse graph focused on the recommended file and explains the fallback', () => {
  overview('empty')
  expect(screen.getByRole('region', { name: 'Understand this repository' }))
    .toHaveTextContent('no matched cross-file links for src/start.py')
  expect(screen.getByRole('link', { name: 'See connections' })).toHaveAttribute('href',
    '/snapshots/example/graph?file=src%2Fstart.py&node=1')
})
