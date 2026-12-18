import { expect, test, vi } from 'vitest'
import { createElement } from 'react'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { validRoadmapProgress } from '../api/browserStorage'
import * as storage from '../api/browserStorage'
import { pages } from '../api/pages'
import { BrowserRoadmap, learningSteps } from './browserRoadmap'

test('offers resume and source reading when graph and documentation are unavailable', async () => {
  const graph = vi.spyOn(pages, 'learnGraph').mockRejectedValue(new Error('Graph unavailable'))
  const progress = vi.spyOn(storage, 'browserRoadmapProgress').mockResolvedValue([])
  const client = new QueryClient()
  try {
    render(createElement(QueryClientProvider, { client }, createElement(MemoryRouter, null,
      createElement(BrowserRoadmap, {
        identity: { snapshotId: 'sample', repository: 'example/sample', commit: 'a'.repeat(40) },
        documented: false, files: ['entry.py'], reading: [{ path: 'entry.py', line: 3 }],
      }))))
    expect(await screen.findByText('Saved connections could not be loaded.')).toBeVisible()
    expect(screen.getByText('Available documentation did not establish a project purpose.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Read entry.py' })).toHaveAttribute('href', expect.stringContaining('line=3'))
    expect(screen.getByRole('link', { name: 'Resume learning' })).toBeVisible()
  } finally {
    client.clear()
    graph.mockRestore()
    progress.mockRestore()
  }
})

test('includes documented purpose only when established and never manufactures a missing connection', () => {
  const args = ['pinned', '/snapshots/pinned/learn'] as const
  const files = ['src/main.py']
  const reading = [{ path: files[0], line: 5 }]
  const complete = learningSteps(...args, true, files, reading, { nodes: [], edges: [] })
  expect(complete.steps.map(step => step.id)).toEqual(['purpose', 'structure', 'read:src/main.py:5', 'review'])
  const partial = learningSteps(...args, false, files, reading)
  expect(partial.steps.map(step => step.id)).toEqual(['structure', 'read:src/main.py:5', 'review'])
  expect(partial.steps[1].href).toContain('line=5')
  expect(partial.connection).toBe(false)
})

test('rejects corrupt, foreign, and oversized progress records', () => {
  const stepIds = ['purpose', 'review']
  expect(validRoadmapProgress({ snapshotId: 'a', completed: ['purpose', 'purpose', 3, 'unknown'] }, 'a', stepIds)).toEqual(['purpose'])
  expect(validRoadmapProgress({ snapshotId: 'b', completed: ['purpose'] }, 'a', stepIds)).toEqual([])
  expect(validRoadmapProgress({ snapshotId: 'a', completed: Array(9).fill('purpose') }, 'a', stepIds)).toEqual([])
  expect(validRoadmapProgress({ snapshotId: 'a', completed: 'purpose' }, 'a', stepIds)).toEqual([])
})
