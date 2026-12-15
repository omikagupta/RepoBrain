import { sourceLanguage } from './browserAnalysis'
import type { Identity } from './contracts'
import { documentLimits, documentPriority, type DocumentationFailure, type ProjectDocuments } from './projectDocuments'

export const importLimits = { entries: 10_000, files: 40, fileBytes: 128 * 1024, totalBytes: 2 * 1024 * 1024 }
const shaPattern = /^[a-f0-9]{40}$/
const repositoryPattern = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?\/[a-z\d_.-]{1,100}$/i
const allowedLicenses = ['MIT', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', '0BSD']
const missingMessages = {
  repository: 'GitHub could not find a public repository at this URL. Check the owner and repository name, and make sure it is public.',
  ref: 'GitHub could not resolve that branch, tag, or commit. Check the ref, or leave it blank to use the default branch.',
  tree: 'GitHub could not load the file list for this commit. Try another ref or a different repository.',
  license: 'GitHub could not find a license at the selected commit. Choose a commit with a supported license, or try Tomli.',
  licenseClassification: 'GitHub could not recognize the license at the selected commit. Choose a commit with a supported license, or try Tomli.',
  source: 'GitHub could not load a source file at the selected commit. Try importing again or choose a different ref.',
  documentation: 'GitHub could not load documentation at the selected commit. Try importing again.',
} as const
type RequestStage = keyof typeof missingMessages
const connectionMessage = 'GitHub could not be reached. Check your connection and retry, or use the direct repository URL if it redirected.'

class GitHubReadFailure extends Error {
  constructor(readonly kind: DocumentationFailure, message: string) { super(message) }
}

export interface ImportedSnapshot {
  snapshot: Identity
  files: Record<string, { text: string; sha256: string }>
  license: { id: string; path: string; text: string }
  skipped: Record<string, number>
  entries: number
  bytes: number
  documentation?: ProjectDocuments
}

function fail(message: string): never { throw new Error(message) }

function repositoryName(value: string) {
  if (!repositoryPattern.test(value) || /\/(?:\.|\.\.)$/.test(value)) fail('Enter a GitHub repository URL such as https://github.com/owner/project.')
  return value
}

export function importInput(url: string, ref: string) {
  const match = /^https:\/\/github\.com\/([^/?#]+\/[^/?#]+)\/?$/.exec(url.trim())
  if (!match) fail('Enter the GitHub repository URL only. Use the separate ref field for a branch, tag, or commit.')
  const repository = repositoryName(match[1])
  const revision = ref.trim()
  if (revision && (revision.length > 200 || revision === '@' || /[^\w./-]|\.\.|\/\//.test(revision) ||
    revision.split('/').some(part => !part || part.startsWith('.') || part.endsWith('.') || part.endsWith('.lock')))) {
    fail('Enter a valid branch, tag, or commit SHA.')
  }
  return { repository, revision }
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('GitHub returned unexpected metadata. Try again later.')
  return value as Record<string, unknown>
}

async function read(url: string, limit: number, signal: AbortSignal, stage: RequestStage): Promise<Uint8Array<ArrayBuffer>> {
  let response: Response
  try {
    response = await fetch(url, { signal, redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer' })
  } catch {
    signal.throwIfAborted()
    throw new GitHubReadFailure('network', connectionMessage)
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    if (response.status === 429 || (response.status === 403 && (response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after')))) {
      const reset = Number(response.headers.get('x-ratelimit-reset'))
      const retry = Number(response.headers.get('retry-after'))
      const when = retry > 0 ? ' in about ' + retry + ' seconds' : reset > Date.now() / 1000
        ? ' after ' + new Date(reset * 1000).toLocaleTimeString() : ' later'
      throw new GitHubReadFailure('rate-limit', 'GitHub rate limit reached. Try again' + when + ', or open Tomli now.')
    }
    if (stage === 'documentation') throw new GitHubReadFailure('http', missingMessages.documentation)
    if (response.status === 404 || (stage === 'ref' && response.status === 422)) fail(missingMessages[stage])
    if (stage === 'ref' && response.status === 409) fail('GitHub could not read commits from this repository. Check that it has at least one commit, or try another repository.')
    fail('GitHub refused the request. Try again later or open Tomli.')
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read().catch(() => {
        signal.throwIfAborted()
        throw new GitHubReadFailure('network', 'The connection to GitHub was interrupted. Check your connection and retry.')
      })
      if (done) break
      total += value.length
      if (total > limit) fail('A GitHub response exceeded the import limit.')
      chunks.push(value)
    }
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
  return bytes
}

async function json(url: string, limit: number, signal: AbortSignal, stage: RequestStage) {
  const bytes = await read(url, limit, signal, stage)
  let data: unknown
  try { data = JSON.parse(new TextDecoder().decode(bytes)) } catch { fail('GitHub returned unreadable metadata.') }
  return record(data)
}

function safePath(value: unknown): value is string {
  // Reject ASCII controls and backslashes in repository paths.
  // eslint-disable-next-line no-control-regex
  return typeof value === 'string' && value.length <= 512 && !/[\\\x00-\x1f\x7f]/.test(value) &&
    value.split('/').every(part => !!part && part !== '.' && part !== '..')
}

async function digest(bytes: Uint8Array<ArrayBuffer>, algorithm: 'SHA-1' | 'SHA-256') {
  return Array.from(new Uint8Array(await crypto.subtle.digest(algorithm, bytes)), item => item.toString(16).padStart(2, '0')).join('')
}

async function gitBlobHash(bytes: Uint8Array<ArrayBuffer>) {
  const header = new TextEncoder().encode('blob ' + bytes.length + '\0')
  const blob = new Uint8Array(header.length + bytes.length)
  blob.set(header)
  blob.set(bytes, header.length)
  return digest(blob, 'SHA-1')
}

export async function importGitHub(url: string, ref: string, signal: AbortSignal, progress: (message: string) => void): Promise<ImportedSnapshot> {
  const { repository, revision } = importInput(url, ref)
  const api = 'https://api.github.com/repos/'
  progress('Checking the public repository')
  const repo = await json(api + repository, 64 * 1024, signal, 'repository')
  if (repo.private !== false || typeof repo.full_name !== 'string' || typeof repo.default_branch !== 'string') fail('Choose a public GitHub repository.')
  const canonical = repositoryName(repo.full_name)
  if (canonical.toLowerCase() !== repository.toLowerCase()) fail('This repository moved. Enter its current GitHub URL.')
  const base = api + canonical
  progress('Pinning the selected version')
  const commit = await json(base + '/commits/' + encodeURIComponent(revision || repo.default_branch), 1024 * 1024, signal, 'ref')
  const sha = commit.sha
  if (typeof sha !== 'string' || !shaPattern.test(sha) || (shaPattern.test(revision) && sha !== revision)) fail('GitHub did not resolve the requested commit.')
  const treeSha = record(record(commit.commit).tree).sha
  if (typeof treeSha !== 'string' || !shaPattern.test(treeSha)) fail('GitHub did not identify a commit tree.')
  progress('Reading the file list')
  const tree = await json(base + '/git/trees/' + treeSha + '?recursive=1', 3 * 1024 * 1024, signal, 'tree')
  if (tree.truncated !== false || !Array.isArray(tree.tree) || tree.tree.length > importLimits.entries) fail('The file tree is incomplete or too large. Try a smaller repository.')
  const entries = tree.tree.map(record)
  const paths = new Set<string>()
  for (const entry of entries) {
    if (!safePath(entry.path) || paths.has(entry.path)) fail('GitHub returned an invalid or duplicate file path.')
    paths.add(entry.path)
  }
  progress('Checking license at the pinned commit')
  const license = await json(base + '/license?ref=' + sha, 256 * 1024, signal, 'license')
  let spdx = license.license == null ? undefined : record(license.license).spdx_id
  const licensePath = license.path
  if (!safePath(licensePath) || license.encoding !== 'base64' || typeof license.content !== 'string' ||
    !entries.some(entry => entry.path === licensePath && entry.sha === license.sha &&
      entry.type === 'blob' && (entry.mode === '100644' || entry.mode === '100755'))) {
    fail('GitHub did not identify a regular license file at the selected commit.')
  }
  // GitHub can omit classification on a pinned ref. Use the default branch
  // classification only when it identifies the exact same license blob.
  if (spdx === 'NOASSERTION') {
    const current = await json(base + '/license', 256 * 1024, signal, 'licenseClassification')
    if (current.sha === license.sha && current.path === licensePath) {
      spdx = current.license == null ? undefined : record(current.license).spdx_id
    }
  }
  if (typeof spdx !== 'string' || !allowedLicenses.includes(spdx)) {
    const reason = typeof spdx === 'string' && spdx !== 'NOASSERTION' && spdx !== 'OTHER'
      ? 'The license at this commit is not supported.' : 'GitHub could not recognize the license at this commit.'
    fail(reason + ' Choose a commit with MIT, BSD-2-Clause, BSD-3-Clause, Apache-2.0 or 0BSD, or try Tomli.')
  }
  const licenseBytes = Uint8Array.from(atob(license.content), ch => ch.charCodeAt(0))
  if (await gitBlobHash(licenseBytes) !== license.sha) fail('The license did not match the pinned Git tree.')
  const notice = new TextDecoder('utf-8', { fatal: true }).decode(licenseBytes)
  const files: ImportedSnapshot['files'] = Object.create(null)
  const skipped: Record<string, number> = {}
  const skip = (reason: string) => { skipped[reason] = (skipped[reason] ?? 0) + 1 }
  let bytes = 0
  let count = 0
  let attempted = 0
  for (const entry of entries.sort((a, b) => String(a.path) < String(b.path) ? -1 : 1)) {
    signal.throwIfAborted()
    if (entry.type === 'tree') continue
    if (entry.mode === '120000' || entry.type === 'commit' || entry.mode === '160000') { skip('Symlinks and submodules'); continue }
    const path = String(entry.path)
    if (documentPriority(path) >= 0) continue
    if (entry.type !== 'blob' || !['100644', '100755'].includes(String(entry.mode)) || !sourceLanguage(path)) { skip('Unsupported files'); continue }
    const size = entry.size
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0 || size > importLimits.fileBytes) { skip('File size limit'); continue }
    if (typeof entry.sha !== 'string' || !shaPattern.test(entry.sha)) fail('GitHub returned an invalid source identifier.')
    if (attempted >= importLimits.files || bytes + size > importLimits.totalBytes) { skip('Import budget'); continue }
    attempted += 1
    progress('Reading source files · ' + attempted + ' of up to ' + importLimits.files)
    const body = await read('https://raw.githubusercontent.com/' + canonical + '/' + sha + '/' + path.split('/').map(encodeURIComponent).join('/'), importLimits.fileBytes, signal, 'source')
    if (body.length !== size) fail('Source size did not match the pinned Git tree.')
    if (await gitBlobHash(body) !== entry.sha) fail('Source content did not match the pinned Git tree.')
    let text: string
    try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body) } catch { skip('Non-UTF-8 or binary files'); continue }
    // eslint-disable-next-line no-control-regex
    if (/[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(text) || text.startsWith('version https://git-lfs.github.com/spec/v1')) { skip('Non-UTF-8, binary or Git LFS files'); continue }
    files[path] = { text, sha256: await digest(body, 'SHA-256') }
    bytes += size
    count += 1
  }
  signal.throwIfAborted()
  if (!count) {
    if (attempted || skipped['File size limit']) {
      fail('No supported source files could be saved. Choose a commit with smaller UTF-8 source files. The per-file limit is 128 KiB.')
    }
    fail('This commit has no supported source files. Choose a repository with Python, JavaScript, TypeScript, Java, C or C++ source, or try Tomli.')
  }
  const documentation: ProjectDocuments = { commitSha: sha, files: Object.create(null) }
  let documentBytes = 0
  let documentAttempts = 0
  const candidates = entries.filter(entry => entry.type === 'blob' && ['100644', '100755'].includes(String(entry.mode)) &&
    documentPriority(String(entry.path)) >= 0)
  // The source pass already sorted paths. Stable sort keeps that order within each priority.
  candidates.sort((a, b) => documentPriority(String(a.path)) - documentPriority(String(b.path)))
  for (const entry of candidates) {
    signal.throwIfAborted()
    const path = String(entry.path)
    const size = entry.size
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0 || size > documentLimits.fileBytes) {
      skip('Documentation file size limit'); continue
    }
    if (documentAttempts >= documentLimits.files || documentBytes + size > documentLimits.totalBytes) {
      skip('Documentation import budget'); continue
    }
    if (typeof entry.sha !== 'string' || !shaPattern.test(entry.sha)) fail('GitHub returned an invalid documentation identifier.')
    documentAttempts++
    documentBytes += size
    progress('Reading pinned documentation · ' + documentAttempts + ' of up to ' + documentLimits.files)
    let body: Uint8Array<ArrayBuffer>
    try {
      body = await read('https://raw.githubusercontent.com/' + canonical + '/' + sha + '/' + path.split('/').map(encodeURIComponent).join('/'),
        documentLimits.fileBytes, signal, 'documentation')
    } catch (error) {
      signal.throwIfAborted()
      if (!(error instanceof GitHubReadFailure)) throw error
      documentation.files = Object.create(null)
      documentation.unavailable = error.kind
      break
    }
    if (body.length !== size || await gitBlobHash(body) !== entry.sha) fail('Documentation did not match the pinned Git tree.')
    let text: string
    try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body) } catch { skip('Non-UTF-8 documentation'); continue }
    // eslint-disable-next-line no-control-regex
    if (/[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(text) || text.startsWith('version https://git-lfs.github.com/spec/v1')) {
      skip('Binary or Git LFS documentation'); continue
    }
    documentation.files[path] = { text, sha256: await digest(body, 'SHA-256') }
  }
  signal.throwIfAborted()
  return { snapshot: { snapshot_id: crypto.randomUUID(), repository: canonical, commit_sha: sha },
    files, license: { id: spdx, path: licensePath, text: notice }, skipped, entries: entries.length, bytes, documentation }
}
