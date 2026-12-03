import type {
  Answer, Direction, GraphSummary, Mode, Neighborhood, NodeKind, NodePage,
  Readiness, Relationship, SearchResponse, Snapshot, SourceWindow,
} from './contracts'
import { pages, publicDemo } from './pages'
import type { LearningChange, LearningState, Understanding } from './contracts'

const base = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')
let accessToken: string | undefined
let expireSession: () => void = () => undefined
export function setApiSession(token?: string, onExpired: () => void = () => undefined) {
  accessToken = token
  expireSession = onExpired
}
const messages: Record<number, string> = {
  404: 'The requested snapshot or source could not be found.',
  409: 'This snapshot needs preparation. Check its graph and index status.',
  422: 'Check the submitted values and try again.',
  429: 'The service is busy. Try again after the current requests finish.',
  502: 'An upstream service returned an invalid response.',
  503: 'A required service is unavailable.',
  504: 'The request timed out.',
}
const actions: Record<string, string> = {
  repository_limit: 'You have reached the repository limit. Remove a repository before adding another.',
  ingestion_busy: 'An ingestion is already running. Wait for it to finish before retrying.',
  github_rate_limited: 'GitHub has temporarily limited requests. Wait before retrying.',
  generation_unavailable: 'Set the generation endpoint and model in the backend environment. Search and graph exploration are still available.',
  generation_timeout: 'The model ran out of time. Retry the request when you are ready.',
  invalid_generation_output: 'The model response failed format or citation validation. Retry to request a new response.',
  embedding_unavailable: 'Configure the pinned embedding model on the backend before using this retrieval mode.',
  vector_index_unavailable: 'Build the vector index for this snapshot from the repository workspace.',
  search_index_unavailable: 'Build the lexical index for this snapshot from the repository workspace.',
  graph_analysis_unavailable: 'Analyze this snapshot with the graph CLI from the repository workspace.',
}
export class ApiError extends Error {
  constructor(public status: number, public code: string, public requestId: string | null, message: string, public retryAfter?: number) {
    super(message)
  }
}

function errorFields(body: unknown) {
  if (!body || typeof body !== 'object' || !('error' in body)) return {}
  const error = body.error
  if (!error || typeof error !== 'object') return {}
  return {
    code: 'code' in error && typeof error.code === 'string' ? error.code : undefined,
    message: 'message' in error && typeof error.message === 'string' ? error.message : undefined,
    id: 'request_id' in error && typeof error.request_id === 'string' ? error.request_id : undefined,
  }
}

async function request<T>(path: string, signal?: AbortSignal, payload?: object, method = payload ? 'POST' : 'GET'): Promise<T> {
  if (publicDemo) throw new ApiError(405, 'demo_read_only', null, 'This operation is unavailable in the public demo.')
  let response: Response
  const token = accessToken
  try {
    response = await fetch(base + '/api/v1' + path, {
      signal,
      headers: { Accept: 'application/json', ...(payload ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      method, body: payload ? JSON.stringify(payload) : undefined,
      redirect: 'error',
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ApiError(0, 'network_error', null, 'The backend could not be reached. Check that it is running.')
  }
  if (response.status === 204) return undefined as T
  let body: unknown
  try {
    body = await response.json()
  } catch (error) {
    if (signal?.aborted) throw error
  }
  if (!response.ok) {
    if (response.status === 401 && token && accessToken === token) expireSession()
    const { code, message, id } = errorFields(body)
    const retry = response.headers.get('Retry-After')
    const seconds = retry && /^\d{1,6}$/.test(retry) ? Number(retry) : undefined
    const detail = (code && Object.hasOwn(actions, code) ? actions[code] : message) || messages[response.status] || 'The request failed.'
    throw new ApiError(response.status, code ?? 'http_error', id ?? response.headers.get('X-Request-ID'),
      seconds && code !== 'repository_limit' ? detail + ' Retry in about ' + seconds + ' seconds.' : detail, seconds)
  }
  if (!body || typeof body !== 'object') {
    throw new ApiError(502, 'invalid_response', response.headers.get('X-Request-ID'), 'The backend returned an invalid response.')
  }
  return body as T
}

const scope = (id: string) => '/snapshots/' + encodeURIComponent(id)
const withQuery = (path: string, entries: [string, string | number | null | undefined][]) => {
  const query = new URLSearchParams()
  for (const [key, value] of entries) if (value !== null && value !== undefined && value !== '') query.append(key, String(value))
  return path + '?' + query.toString()
}

export const api = {
  understanding: (id: string, signal?: AbortSignal) => request<Understanding>(scope(id) + '/understanding', signal),
  explainProject: (id: string) => request<Answer>(scope(id) + '/understanding/explanation', undefined, {}),
  learningState: (id: string, signal?: AbortSignal) =>
    request<LearningState>(scope(id) + '/learning', signal),
  changeLearning: (id: string, change: LearningChange) =>
    request<LearningState>(scope(id) + '/learning', undefined, change),
  generateLesson: (id: string, unit: string, difficulty: string) =>
    request<Answer>(scope(id) + '/learning/generate', undefined, { unit, difficulty }),
  uploadPolicy: (signal?: AbortSignal) => request<{ enabled: boolean; max_bytes: number }>('/projects/upload-policy', signal),
  projects: (q: string, signal?: AbortSignal) => request<ProjectRecord[]>(withQuery('/projects', [['q', q]]), signal),
  createProject: (repository: string, ref: string) => request<ProjectRecord>('/projects', undefined, { repository, ref }),
  renameProject: (id: string, name: string) => request<ProjectRecord>('/projects/' + encodeURIComponent(id) + '/rename', undefined, { name }),
  projectJob: (id: string, action: 'cancel' | 'retry') => request<ProjectRecord>('/projects/' + encodeURIComponent(id) + '/jobs/' + action, undefined, {}),
  deleteProject: (id: string) => request<void>('/projects/' + encodeURIComponent(id), undefined, undefined, 'DELETE'),
  provision: () => request<Workspace>('/workspace', undefined, undefined, 'POST'),
  workspace: (signal?: AbortSignal) => request<Workspace>('/workspace', signal),
  removeRepository: (id: string) => request<void>('/workspace/repositories/' + encodeURIComponent(id), undefined, undefined, 'DELETE'),
  removeWorkspace: () => request<void>('/workspace', undefined, undefined, 'DELETE'),
  removeAccount: () => request<void>('/workspace/account', undefined, undefined, 'DELETE'),
  ingest: (repository: string, ref?: string) => request<Snapshot>('/repositories/ingestions', undefined, { repository, ref }),
  snapshot: (id: string, signal?: AbortSignal) => publicDemo ? pages.snapshot(id, signal) : request<Snapshot>('/ingestions/' + encodeURIComponent(id), signal),
  readiness: (id: string, signal?: AbortSignal) => publicDemo ? pages.readiness(id, signal) : request<Readiness>(scope(id) + '/readiness', signal),
  summary: (id: string, signal?: AbortSignal) => publicDemo ? pages.summary(id, signal) : request<GraphSummary>(scope(id) + '/graph', signal),
  nodes: (id: string, filter: { kind: NodeKind | ''; name: string; path: string; cursor: string | null }, signal?: AbortSignal) =>
    publicDemo ? pages.nodes(id, filter, signal) : request<NodePage>(withQuery(scope(id) + '/nodes', [
      ['limit', 24], ['kind', filter.kind], ['qualified_name_prefix', filter.name], ['path', filter.path], ['cursor', filter.cursor],
    ]), signal),
  neighborhood: (id: string, node: string, direction: Direction, depth: 1 | 2, relationships: Relationship[], signal?: AbortSignal) =>
    publicDemo ? pages.neighborhood(id, node, direction, depth, relationships, signal) : request<Neighborhood>(withQuery(scope(id) + '/neighborhood', [
      ['node_id', node], ['direction', direction], ['depth', depth], ...relationships.map((value): [string, Relationship] => ['relationship', value]),
    ]), signal),
  source: (id: string, path: string, start: number | null, end: number | null, signal?: AbortSignal) =>
    publicDemo ? pages.source(id, path, start, end, signal)
      : request<SourceWindow>(withQuery(scope(id) + '/source', [['path', path], ['start_line', start], ['end_line', end]]), signal),
  search: (id: string, mode: Mode, q: string, limit: number, signal?: AbortSignal) =>
    publicDemo && mode === 'lexical' ? pages.search(id, q, limit, signal)
      : request<SearchResponse>(withQuery(scope(id) + '/search/' + mode, [['q', q], ['limit', limit]]), signal),
  answer: (id: string, question: string, mode: Mode, signal?: AbortSignal) =>
    request<Answer>(scope(id) + '/answer', signal, { question, retrieval_mode: mode }),
  followUp: (id: string, question: string, mode: Mode, previousQuestions: string[], reference: string | null, signal: AbortSignal) =>
    request<Answer>(scope(id) + '/conversation/answer', signal, {
      snapshot_id: id, question, retrieval_mode: mode, previous_questions: previousQuestions, reference,
    }),
  sessions: (id: string, offset: number, signal: AbortSignal) => request<SessionPage>(scope(id) + '/sessions?offset=' + offset, signal),
  sessionLibrary: (filters: URLSearchParams, signal: AbortSignal) => request<{ items: LibraryCard[]; next_offset: number | null }>('/session-library?' + filters, signal),
  organizeSession: (id: string, chat: string, action: 'pin' | 'archive', value: boolean) =>
    request<SessionCard>(scope(id) + '/sessions/' + chat + '/organization', undefined, { action, value }),
  startSession: (id: string) => request<SessionCard>(scope(id) + '/sessions', undefined, undefined, 'POST'),
  readSession: (id: string, chat: string, signal: AbortSignal) => request<SessionDetail>(scope(id) + '/sessions/' + chat, signal),
  renameSession: (id: string, chat: string, title: string) => request<SessionCard>(scope(id) + '/sessions/' + chat + '/title', undefined, { title }),
  deleteSession: (id: string, chat: string) => request<void>(scope(id) + '/sessions/' + chat, undefined, undefined, 'DELETE'),
  saveTurn: (id: string, chat: string, turn: TurnRequest, signal: AbortSignal) =>
    request<{ revision: number; answer: Answer }>(scope(id) + '/sessions/' + chat + '/turns', signal, turn),
}

export interface SessionCard {
  id: string
  title: string
  snapshot_id: string
  message_count: number
  updated_at: string
  pinned: boolean
  archived: boolean
}
export interface LibraryCard extends SessionCard { repository: string; commit_sha: string; source_digest: string | null }
interface SessionPage { items: SessionCard[]; next_offset: number | null }
export interface TurnRequest {
  snapshot_id: string
  question: string
  retrieval_mode: Mode
  previous_questions: string[]
  reference: string | null
  revision: number
  request_id: string
  replace_latest: boolean
}
export interface SessionDetail extends SessionCard {
  revision: number
  turns: { request: TurnRequest; answer: Answer }[]
}

export interface Workspace {
  id: string
  repository_count: number
  repository_limit: number
  snapshots: { id: string; repository: string; commit_sha: string; snapshot_id: string }[]
}

export interface ProjectRecord {
  id: string
  name: string
  repository: string
  ref: string
  snapshot_id: string | null
  commit_sha: string | null
  source_digest?: string | null
  state: 'queued' | 'ingesting' | 'analyzing' | 'indexing' | 'completed' | 'failed' | 'cancelled'
  error: string | null
}

export function uploadProject(file: File, name: string, signal: AbortSignal, progress: (sent: number) => void): Promise<ProjectRecord> {
  return new Promise((resolve, reject) => {
    if (publicDemo || signal.aborted) { reject(new Error('Upload unavailable.')); return }
    const xhr = new XMLHttpRequest()
    xhr.open('POST', base + '/api/v1/projects/upload?' + new URLSearchParams({ name }))
    xhr.setRequestHeader('Content-Type', 'application/zip')
    xhr.responseType = 'json'
    xhr.timeout = 60_000
    const cancel = () => xhr.abort()
    signal.addEventListener('abort', cancel, { once: true })
    xhr.onloadend = () => signal.removeEventListener('abort', cancel)
    xhr.upload.onprogress = (event) => progress(event.loaded)
    xhr.onload = () => {
      if (xhr.status === 202) resolve(xhr.response as ProjectRecord)
      else {
        const { code, message, id } = errorFields(xhr.response)
        reject(new ApiError(xhr.status, code ?? 'upload_failed', id ?? null, message ?? 'ZIP upload failed.'))
      }
    }
    xhr.onerror = xhr.ontimeout = () => reject(new Error('ZIP upload did not finish. Check Projects before retrying.'))
    xhr.onabort = () => reject(new Error('Upload cancelled. Check Projects before retrying.'))
    xhr.send(file)
  })
}
