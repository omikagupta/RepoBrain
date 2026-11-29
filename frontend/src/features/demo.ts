import { useQuery } from '@tanstack/react-query'
import { uuidPattern, validRepository } from '../api/validation'
import { hosted } from './auth'
import { pages, publicDemo } from '../api/pages'

export interface PreparedSnapshot {
  snapshot_id: string
  repository: string
  commit_sha: string
}

export function isPreparedSnapshot(value: unknown): value is PreparedSnapshot {
  return !!value && typeof value === 'object'
    && 'snapshot_id' in value && typeof value.snapshot_id === 'string' && uuidPattern.test(value.snapshot_id)
    && 'repository' in value && typeof value.repository === 'string' && validRepository(value.repository)
    && 'commit_sha' in value && typeof value.commit_sha === 'string' && /^[0-9a-f]{40}$/.test(value.commit_sha)
}

async function readDemo(signal: AbortSignal): Promise<PreparedSnapshot[] | null> {
  if (publicDemo) return pages.manifest(signal)
  const response = await fetch('/demo-config.json', { signal, redirect: 'error' })
  if (response.status === 404 || (response.ok && response.headers.get('content-type')?.includes('text/html'))) return null
  if (!response.ok) throw new Error('Could not read demo configuration.')
  const value: unknown = await response.json()
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 1 || !('snapshots' in value) || !Array.isArray(value.snapshots)
    || value.snapshots.length > 30 || !value.snapshots.every(isPreparedSnapshot)) throw new Error('Invalid demo configuration.')
  const snapshots = value.snapshots.map(({ snapshot_id, repository, commit_sha }) => ({ snapshot_id, repository, commit_sha }))
  if (new Set(snapshots.map(({ snapshot_id }) => snapshot_id)).size !== snapshots.length) throw new Error('Invalid demo configuration.')
  return snapshots
}

export function useDemo() {
  const config = useQuery({ queryKey: ['local-demo-config'], queryFn: ({ signal }) => readDemo(signal), enabled: !hosted, staleTime: Infinity, retry: false })
  return { snapshots: config.data ?? [], readOnly: !hosted && config.data !== null, loading: !hosted && config.isPending, error: config.error }
}
