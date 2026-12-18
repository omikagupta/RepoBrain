import { browserKey, browserProfile, cDialect, graphLimits, sourceLanguage, type BrowserSnapshot } from './browserAnalysis'
import { importLimits } from './githubImport'
import { documentHashMatches, validProjectDocuments } from './projectDocuments'
import { sourceLines, uuidPattern, validRepository } from './validation'

const databaseName = 'repobrain-browser'
const storeName = 'snapshots'
const progressStore = 'learning-progress'
export const browserDatabaseVersion = 2
export const savedSnapshotLimit = 5

let pendingOpen = Promise.resolve()
let upgradeBlocked = false
const blockedUpgrade = () => new Error('Close other RepoBrain tabs and try again.')

function open(): Promise<IDBDatabase> {
  // Serialize open requests so a blocked upgrade also rejects callers queued behind it.
  const result = pendingOpen.then(openDatabase)
  pendingOpen = result.then(() => undefined, () => undefined)
  return result
}

function openDatabase(): Promise<IDBDatabase> {
  if (upgradeBlocked) return Promise.reject(blockedUpgrade())
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, browserDatabaseVersion)
    request.onupgradeneeded = ({ oldVersion }) => {
      if (oldVersion === 0) request.result.createObjectStore(storeName, { keyPath: 'key' })
      request.result.createObjectStore(progressStore)
    }
    let blocked = false
    request.onerror = () => {
      if (blocked) upgradeBlocked = false
      reject(request.error)
    }
    request.onblocked = () => {
      blocked = true
      upgradeBlocked = true
      reject(blockedUpgrade())
    }
    request.onsuccess = () => {
      const db = request.result
      if (blocked) { upgradeBlocked = false; db.close(); return }
      db.onversionchange = () => db.close()
      resolve(db)
    }
  })
}

function complete(transaction: IDBTransaction, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      try { transaction.abort() } catch (error) {
        if (!(error instanceof DOMException && error.name === 'InvalidStateError')) throw error
      }
    }
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    transaction.oncomplete = () => { signal?.removeEventListener('abort', abort); resolve() }
    transaction.onabort = () => {
      signal?.removeEventListener('abort', abort)
      reject(signal?.aborted ? signal.reason : transaction.error ?? new Error('Browser storage transaction did not finish.'))
    }
  })
}

function usable(value: BrowserSnapshot): boolean {
  try {
    const { snapshot, files, analysis, license } = value
    const profile = browserProfile(files)
    if (value.analyzer !== profile.analyzer || value.scope !== profile.scope ||
      !uuidPattern.test(snapshot.snapshot_id) || !validRepository(snapshot.repository) ||
      !/^[a-f0-9]{40}$/.test(snapshot.commit_sha) || value.key !== browserKey(snapshot, profile) ||
      (value.documentation !== undefined && !validProjectDocuments(value.documentation, snapshot.commit_sha)) ||
      typeof license.id !== 'string' || typeof license.text !== 'string' || license.text.length > 256 * 1024 ||
      typeof license.path !== 'string' || !safePath(license.path) ||
      !Number.isSafeInteger(value.entries) || value.entries < 0 || value.entries > importLimits.entries ||
      !value.skipped || typeof value.skipped !== 'object' ||
      Object.values(value.skipped).some(count => !Number.isSafeInteger(count) || count < 0) ||
      !Array.isArray(analysis.nodes) || analysis.nodes.length > graphLimits.nodes ||
      !Array.isArray(analysis.edges) || analysis.edges.length > graphLimits.edges ||
      !Array.isArray(analysis.diagnostics) || analysis.diagnostics.length > graphLimits.diagnostics) return false
    const sizes = Object.entries(files)
    if (!sizes.length || sizes.length > importLimits.files) return false
    const lineCounts = new Map<string, number>()
    let bytes = 0
    for (const [path, file] of sizes) {
      if (!safePath(path) || !sourceLanguage(path) || typeof file.text !== 'string' ||
        file.text.length > importLimits.fileBytes || !/^[a-f0-9]{64}$/.test(file.sha256)) return false
      const size = new TextEncoder().encode(file.text).length
      if (size > importLimits.fileBytes) return false
      bytes += size
      lineCounts.set(path, sourceLines(file.text).length)
    }
    if (bytes !== value.bytes || bytes > importLimits.totalBytes) return false
    const byId = new Map<string, BrowserSnapshot['analysis']['nodes'][number]>()
    const edgeIds = new Set<string>()
    const modules = new Set<string>()
    for (const node of analysis.nodes) {
      const lines = lineCounts.get(node.path)
      if (node.snapshot_id !== snapshot.snapshot_id || !uuidPattern.test(node.id) || byId.has(node.id) ||
        typeof node.qualified_name !== 'string' || node.qualified_name.length > 1024 ||
        !['module', 'class', 'function', 'method'].includes(node.kind) || lines === undefined ||
        (lines ? !Number.isSafeInteger(node.start_line) || !Number.isSafeInteger(node.end_line) ||
          node.start_line! < 1 || node.end_line! < node.start_line! || node.end_line! > lines
          : node.start_line !== null || node.end_line !== null)) return false
      byId.set(node.id, node)
      const native = cDialect(node.path)
      if (node.kind === 'module' && (!native || node.qualified_name === node.path)) {
        if (native && (modules.has(node.path) || node.start_line !== (lines ? 1 : null) || node.end_line !== (lines || null))) return false
        modules.add(node.path)
      }
    }
    return modules.size === sizes.length &&
      analysis.summary.snapshot_id === snapshot.snapshot_id && analysis.summary.repository === snapshot.repository &&
      analysis.summary.commit_sha === snapshot.commit_sha && analysis.summary.analyzed_files === sizes.length &&
      analysis.summary.node_count === analysis.nodes.length && analysis.summary.edge_count === analysis.edges.length &&
      Number.isSafeInteger(analysis.summary.diagnostic_count) && analysis.summary.diagnostic_count >= analysis.diagnostics.length &&
      Array.isArray(analysis.summary.supported_relationships) &&
      analysis.summary.supported_relationships.every(value => value === 'CONTAINS' || value === 'IMPORTS') &&
      analysis.edges.every(edge => {
        const source = byId.get(edge.source_id)
        const target = byId.get(edge.target_id)
        if (!source || !target || edge.snapshot_id !== snapshot.snapshot_id || typeof edge.id !== 'string' ||
          edgeIds.has(edge.id) || typeof edge.provenance !== 'string' || edge.provenance.length > 180 ||
          !Number.isSafeInteger(edge.line) || edge.line! < 1 || edge.line! > lineCounts.get(source.path)! ||
          (edge.column !== null && (!Number.isSafeInteger(edge.column) || edge.column < 0))) return false
        edgeIds.add(edge.id)
        const sourceNative = !!cDialect(source.path)
        const targetNative = !!cDialect(target.path)
        if (edge.relationship === 'IMPORTS') return source.kind === 'module' && target.kind === 'module' &&
          sourceNative === targetNative && (!sourceNative ||
            (source.qualified_name === source.path && target.qualified_name === target.path))
        return edge.relationship === 'CONTAINS' && source.path === target.path && edge.line === target.start_line &&
          (!sourceNative || (source.id !== target.id && source.start_line! <= target.start_line! && source.end_line! >= target.end_line!)) &&
          (target.kind !== 'module' || (targetNative && target.qualified_name !== target.path))
      }) &&
      analysis.diagnostics.every(item => Number.isSafeInteger(item.line) && item.line > 0 &&
        item.line <= Math.max(1, lineCounts.get(item.path) ?? 0) && lineCounts.has(item.path) &&
        typeof item.detail === 'string' && ['syntax', 'ambiguous', 'unsupported', 'unresolved', 'external'].includes(item.kind))
  } catch { return false }
}

function safePath(path: string) {
  return path.length <= 512 && !path.includes('\\') && path.split('/').every(part => part && part !== '.' && part !== '..')
}

export async function restoreBrowserSnapshots() {
  const db = await open()
  try {
    const transaction = db.transaction(storeName, 'readonly')
    const finished = complete(transaction)
    const request = transaction.objectStore(storeName).getAll(undefined, savedSnapshotLimit)
    await finished
    const candidates = (request.result as BrowserSnapshot[]).filter(usable)
    const records: BrowserSnapshot[] = []
    for (const candidate of candidates) {
      const files = [...Object.values(candidate.files), ...Object.values(candidate.documentation?.files ?? {})]
      const valid = await Promise.all(files.map(documentHashMatches))
      if (valid.every(Boolean)) records.push(candidate)
    }
    return { records, invalid: request.result.length - records.length }
  } finally { db.close() }
}

export async function saveBrowserSnapshot(snapshot: BrowserSnapshot, signal: AbortSignal) {
  signal.throwIfAborted()
  if (!usable(snapshot)) throw new Error('Analysis produced an invalid snapshot. No files were saved.')
  const db = await open()
  try {
    signal.throwIfAborted()
    const transaction = db.transaction(storeName, 'readwrite')
    const finished = complete(transaction, signal)
    const store = transaction.objectStore(storeName)
    const keys = store.getAllKeys(undefined, savedSnapshotLimit)
    let full = false
    keys.onsuccess = () => {
      full = keys.result.length >= savedSnapshotLimit && !keys.result.includes(snapshot.key)
      if (full) transaction.abort()
      else store.put(snapshot)
    }
    try { await finished } catch (error) {
      if (full) throw new Error('The browser library is full. Delete a saved snapshot before importing another.')
      if (error instanceof DOMException && error.name === 'QuotaExceededError') {
        throw new Error('Browser storage is full. Free some space or delete a saved snapshot.')
      }
      throw error
    }
  } finally { db.close() }
}

export async function removeBrowserSnapshot(key?: string) {
  const db = await open()
  try {
    const transaction = db.transaction([storeName, progressStore], 'readwrite')
    const finished = complete(transaction)
    const store = transaction.objectStore(storeName)
    const progress = transaction.objectStore(progressStore)
    if (key === undefined) {
      store.clear()
      progress.delete(IDBKeyRange.bound('import:', 'import;', false, true))
    } else {
      store.delete(key)
      progress.delete('import:' + key)
    }
    await finished
  } finally { db.close() }
}

export type RoadmapIdentity = { snapshotId: string; importKey?: string; repository: string; commit: string }
const roadmapKey = (identity: RoadmapIdentity) => identity.importKey
  ? 'import:' + identity.importKey : 'sample:' + identity.repository + ':' + identity.commit

function storedRoadmapProgress(value: unknown, snapshotId: string): string[] {
  if (!value || typeof value !== 'object' || !('snapshotId' in value) || value.snapshotId !== snapshotId ||
    !('completed' in value) || !Array.isArray(value.completed) || value.completed.length > 8) return []
  return [...new Set(value.completed.filter((id): id is string => typeof id === 'string' && id.length <= 540))]
}

export function validRoadmapProgress(value: unknown, snapshotId: string, stepIds: string[]): string[] {
  return storedRoadmapProgress(value, snapshotId).filter(id => stepIds.includes(id))
}

export async function browserRoadmapProgress(identity: RoadmapIdentity, stepIds: string[],
  change?: { step: string; completed: boolean } | 'reset') {
  const db = await open()
  try {
    const stores = identity.importKey ? [storeName, progressStore] : [progressStore]
    const transaction = db.transaction(stores, change ? 'readwrite' : 'readonly')
    const finished = complete(transaction)
    const progress = transaction.objectStore(progressStore)
    const key = roadmapKey(identity)
    let result: string[] = []
    let unavailable = false
    const read = () => {
      const request = progress.get(key)
      request.onsuccess = () => {
        result = validRoadmapProgress(request.result, identity.snapshotId, stepIds)
        if (change === 'reset') { progress.delete(key); result = [] }
        else if (change && stepIds.includes(change.step)) {
          const hidden = storedRoadmapProgress(request.result, identity.snapshotId).filter(id => !stepIds.includes(id))
          result = result.filter(id => id !== change.step)
          if (change.completed) result.push(change.step)
          const completed = [...result, ...hidden].slice(0, 8)
          if (completed.length) progress.put({ snapshotId: identity.snapshotId, completed }, key)
          else progress.delete(key)
        }
      }
    }
    if (identity.importKey) {
      const snapshot = transaction.objectStore(storeName).get(identity.importKey)
      snapshot.onsuccess = () => {
        if (snapshot.result?.snapshot?.snapshot_id === identity.snapshotId) read()
        else unavailable = true
      }
    } else read()
    await finished
    if (unavailable) throw new Error('This saved snapshot is unavailable.')
    return result
  } finally { db.close() }
}
