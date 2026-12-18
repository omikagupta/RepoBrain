import { expect, test } from 'vitest'
import { validRoadmapProgress } from '../api/browserStorage'
import { learningSteps } from './browserRoadmap'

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
