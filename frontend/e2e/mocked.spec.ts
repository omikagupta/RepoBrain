import { expect, test } from '@playwright/test'

const id = '9bdaf39e-b9e0-4acf-89a5-0bfcdda66f53'
const second = '9bdaf39e-b9e0-4acf-89a5-0bfcdda66f54'
const sha = 'a'.repeat(40)
const identity = { snapshot_id: id, repository: 'test/repository', commit_sha: sha }
test.beforeEach(async ({ page }) => {
  await page.route('**/demo-config.json', (route) => route.fulfill({ status: 404 }))
  await page.route('**/api/v1/ingestions/*', (route) => route.fulfill({ json: {
    ...(route.request().url().endsWith(second) ? { ...identity, snapshot_id: second, repository: 'test/second' } : identity),
    state: 'completed', file_count: 1, error: null,
  } }))
  await page.route('**/readiness', (route) => route.fulfill({ json: {
    ...identity, graph_analyzed: false, lexical_version: null, vector_version: null, generation_configured: true,
  } }))
})

test('skip link moves keyboard focus to the workspace', async ({ page }) => {
  await page.goto('/repositories')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
})

test('shows exploration links after a snapshot is selected', async ({ page }) => {
  await page.goto('/repositories')
  const navigation = page.getByRole('navigation', { name: 'Workspace', exact: true })
  await expect(navigation.getByRole('link', { name: 'Projects', exact: true })).toBeVisible()
  await expect(navigation.getByRole('link', { name: 'Overview', exact: true })).toHaveCount(0)
  await page.getByLabel('Snapshot UUID').fill(id)
  await page.getByRole('button', { name: 'Open snapshot' }).click()
  await navigation.getByRole('link', { name: 'Code search', exact: true }).click()
  await expect(page.getByLabel('Retrieval mode')).toHaveValue('lexical')
  await expect(page.getByText('Enter a function name or a word from the code to start searching.')).toBeVisible()
})

test('reopens a snapshot, switches snapshot and handles a missing index', async ({ page }) => {
  await page.goto('/repositories')
  await page.getByLabel('GitHub repository').fill('https://unsafe.example/repo')
  await page.getByRole('button', { name: 'Start ingestion' }).click()
  await expect(page.getByRole('alert')).toContainText('owner/name')
  await page.getByLabel('Snapshot UUID').fill(id)
  await page.getByRole('button', { name: 'Open snapshot' }).click()
  await expect(page.getByRole('heading', { name: identity.repository })).toBeVisible()
  await page.getByRole('link', { name: 'Code search', exact: true }).click()
  await page.route('**/search/vector?*', (route) => route.fulfill({ status: 409, json: {
    error: { code: 'vector_index_unavailable', message: 'Missing index', request_id: 'fixture-request' },
  } }))
  await page.getByLabel('Retrieval mode').selectOption('vector')
  await page.getByLabel('Search query').fill('read_file')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Build the vector index')
  await expect(page.getByRole('alert')).toContainText('fixture-request')
  await page.getByRole('link', { name: 'Snapshot tools' }).click()
  await page.getByLabel('Snapshot UUID').fill(second)
  await page.getByRole('button', { name: 'Open snapshot' }).click()
  await expect(page.getByRole('heading', { name: 'test/second' })).toBeVisible()
})

test('switches between prepared snapshots without showing mutation controls', async ({ page }) => {
  await page.route('**/demo-config.json', (route) => route.fulfill({ json: { snapshots: [
    identity, { ...identity, snapshot_id: second, repository: 'test/second' },
  ] } }))
  await page.goto('/snapshots/' + id + '/overview')
  await page.getByLabel('Repository snapshot').selectOption(second)
  await expect(page.getByRole('heading', { name: 'test/second' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'AI answers' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Prepared repositories' }).click()
  await expect(page.getByRole('heading', { name: 'Prepared repositories' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start ingestion' })).toHaveCount(0)
  await page.goto('/snapshots/9bdaf39e-b9e0-4acf-89a5-0bfcdda66f55/overview')
  await expect(page.getByText('This snapshot is not available in the demo.')).toBeVisible()
})

for (const [label, response] of [
  ['missing', { status: 503 }],
  ['invalid', { json: { snapshots: [{ ...identity, commit_sha: 'invalid' }] } }],
] as const) {
  test(`keeps private demo controls hidden with a ${label} manifest`, async ({ page }) => {
    await page.route('**/demo-config.json', (route) => route.fulfill(response))
    await page.goto('/repositories')
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start ingestion' })).toHaveCount(0)
    await expect(page.getByLabel('Snapshot UUID')).toHaveCount(0)
    await page.goto('/snapshots/' + id + '/answers')
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(page.getByRole('link', { name: 'AI answers' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Generate answer' })).toHaveCount(0)
  })
}

test('cancels answer without duplicate posts and ignores a late response', async ({ page }) => {
  let finish: () => void = () => {}
  const paused = new Promise<void>((resolve) => { finish = resolve })
  let posts = 0
  const chat = { id: second, snapshot_id: id, title: 'Fixture conversation', message_count: 0,
    updated_at: '2026-01-01T00:00:00Z' }
  await page.route('**/sessions?offset=0', (route) => route.fulfill({ json: { items: [chat], next_offset: null } }))
  await page.route('**/sessions/' + second, (route) => route.fulfill({ json: { ...chat, revision: 0, turns: [] } }))
  await page.route('**/sessions/*/turns', async (route) => {
    posts++
    await paused
    await route.fulfill({ status: 503, json: {
      error: { code: 'generation_unavailable', message: 'Unavailable', request_id: 'late' },
    } }).catch(() => {})
  })
  try {
    await page.goto('/snapshots/' + id + '/answers')
    await page.getByLabel('Repository question').fill('read_file')
    const submit = page.getByRole('button', { name: 'Ask RepoBrain' })
    await submit.click()
    await expect(submit).toBeDisabled()
    await expect.poll(() => posts).toBe(1)
    await page.getByRole('button', { name: 'Cancel answer' }).click()
    finish()
    await expect(page.getByText(/Browser request cancelled/)).toBeVisible()
    await expect(page.getByText('late', { exact: true })).toHaveCount(0)
  } finally { finish() }
})

test('filters graph and shows server truncation and textual edges', async ({ page }) => {
  const node = { id, snapshot_id: id, kind: 'module', qualified_name: 'entry', path: 'entry.py',
    start_line: 1, end_line: 1, is_async: false }
  const other = { ...node, id: second, qualified_name: 'reader', path: 'reader.py' }
  await page.route('**/readiness', (route) => route.fulfill({ json: {
    ...identity, graph_analyzed: true, lexical_version: null, vector_version: null,
  } }))
  await page.route('**/nodes?*', (route) => route.fulfill({ json: { items: [node], next_cursor: null } }))
  await page.route('**/neighborhood?*', (route) => route.fulfill({ json: {
    snapshot_id: id, center_node_id: id, depth: 1, truncated: true, nodes: [node, other],
    edges: [{ id: 'edge', snapshot_id: id, source_id: id, target_id: second,
      relationship: 'IMPORTS', line: 1, column: 0, provenance: 'fixture' }],
  } }))
  await page.goto('/snapshots/' + id + '/graph')
  await page.getByLabel('Qualified name prefix').fill('entry')
  await page.getByLabel('Exact file path').fill('entry.py')
  await page.getByLabel('Node kind').selectOption('module')
  const filtered = page.waitForRequest((request) => request.url().includes('/nodes?limit=24&kind=module'))
  await page.getByRole('button', { name: 'Apply filters' }).click()
  const filters = new URL((await filtered).url()).searchParams
  expect(filters.get('qualified_name_prefix')).toBe('entry')
  expect(filters.get('path')).toBe('entry.py')
  await page.getByRole('button', { name: /entry\s*entry\.py/ }).click()
  await expect(page.getByText(/server truncated/)).toBeVisible()
  const imports = page.waitForRequest((request) => request.url().includes('relationship=IMPORTS'))
  await page.getByLabel('Relationship').selectOption('IMPORTS')
  await imports
  await page.getByText(/Text view/).click()
  await expect(page.locator('.edge-list')).toContainText(/entry\s*IMPORTS →\s*reader/)
  const expanded = page.waitForRequest((request) => request.url().includes('/neighborhood?') && request.url().includes('depth=2'))
  await page.getByRole('button', { name: 'Expand neighborhood' }).click()
  await expanded
  await expect(page.getByRole('button', { name: 'Expand neighborhood' })).toBeDisabled()
  await page.getByRole('button', { name: 'Collapse neighborhood' }).click()
  await expect(page.getByText('Text view · 1 nodes, 0 relationships')).toBeVisible()
  await page.getByLabel('Direction').selectOption('incoming')
  await expect(page).toHaveURL(/direction=incoming/)
  await page.getByLabel('Layout').selectOption('network')
  await expect(page).toHaveURL(/layout=network/)
  await page.reload()
  await expect(page.getByLabel('Direction')).toHaveValue('incoming')
  await expect(page.getByLabel('Relationship')).toHaveValue('IMPORTS')
  await expect(page.getByLabel('Layout')).toHaveValue('network')
  await expect(page.getByLabel('Depth')).toHaveValue('0')
  for (const format of ['SVG', 'JSON']) {
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export ' + format }).click()
    expect((await download).suggestedFilename()).toBe('repobrain-bounded-graph.' + format.toLowerCase())
  }
  await page.getByRole('button', { name: 'Reset exploration' }).click()
  await expect(page.getByLabel('Qualified name prefix')).toHaveValue('')
  await expect(page.getByText('Choose a node to load its neighborhood.')).toBeVisible()
})

test('shows an empty graph without offering neighborhood expansion', async ({ page }) => {
  await page.route('**/readiness', (route) => route.fulfill({ json: {
    ...identity, graph_analyzed: true, lexical_version: null, vector_version: null,
  } }))
  await page.route('**/nodes?*', (route) => route.fulfill({ json: { items: [], next_cursor: null } }))
  await page.goto('/snapshots/' + id + '/graph')
  await expect(page.getByRole('heading', { name: 'Graph Studio' })).toBeVisible()
  await expect(page.getByText('No nodes matched these filters.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Expand neighborhood' })).toBeDisabled()
  await expect(page.locator('.graph-canvas')).toHaveCount(0)
})


test('static understanding stays visible across unavailable and failed generation', async ({ page }) => {
  let configured = false
  let attempts = 0
  await page.route('**/readiness', (route) => route.fulfill({ json: {
    ...identity, graph_analyzed: true, lexical_version: 'fixture', vector_version: null,
    generation_configured: configured,
  } }))
  await page.route('**/api/v1/snapshots/*/understanding', (route) => route.fulfill({ json: {
    ...identity, files: [], file_count: 0, node_count: 0, edge_count: 0, diagnostics: 0,
    symbols: [], relationships: [], entry_candidates: [], imports: [], descriptions: [], sampled_files: 0,
  } }))
  await page.route('**/api/v1/snapshots/*/understanding/explanation', (route) => {
    attempts += 1
    return route.fulfill({ status: attempts === 1 ? 504 : 502, json: { error: {
      code: attempts === 1 ? 'generation_timeout' : 'invalid_generation_output',
      request_id: 'ai-fixture',
    } } })
  })
  await page.goto('/snapshots/' + id + '/understanding')
  await expect(page.getByRole('heading', { name: 'Project purpose' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Generate AI Explanation' })).toHaveCount(0)
  expect(attempts).toBe(0)
  configured = true
  await page.reload()
  await page.getByRole('button', { name: 'Generate AI Explanation' }).click()
  await expect(page.getByRole('alert')).toContainText('ran out of time')
  await expect(page.getByRole('alert')).toContainText('ai-fixture')
  expect(attempts).toBe(1)
  await page.getByRole('button', { name: 'Retry AI Explanation' }).click()
  await expect(page.getByRole('alert')).toContainText('failed format or citation validation')
  await expect(page.getByRole('heading', { name: 'Project purpose' })).toBeVisible()
  expect(attempts).toBe(2)
})
