import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import bundle from '../pages-data/snapshot.json' with { type: 'json' }

test('approved source hashes and exported graph agree with the pinned snapshot', () => {
  expect(bundle.snapshot.repository).toBe('hukkin/tomli')
  expect(bundle.snapshot.commit_sha).toBe('43a86ade8b795c6ef9b4ec53372a607cd1ed426f')
  expect(bundle.nodes).toHaveLength(bundle.summary.node_count)
  expect(bundle.edges).toHaveLength(bundle.summary.edge_count)
  const nodes = new Set(bundle.nodes.map((node) => node.id))
  for (const edge of bundle.edges) {
    expect(edge.snapshot_id).toBe(bundle.snapshot.snapshot_id)
    expect(nodes.has(edge.source_id) && nodes.has(edge.target_id)).toBe(true)
  }
  for (const file of Object.values(bundle.files)) {
    expect(createHash('sha256').update(file.text, 'utf8').digest('hex')).toBe(file.sha256)
  }
})

test('search, source and graph work from a project subpath without API requests', async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? 'http://127.0.0.1:4190').origin
  const external: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.origin !== origin || url.pathname.includes('/api/')) external.push(url.pathname)
  })
  await page.goto('./')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Understand code\.\s*Beyond the file\./)
  await expect(page.getByRole('link', { name: 'View GitHub' })).toHaveAttribute('href', 'https://github.com/omikagupta/RepoBrain')
  const screenshot = page.getByRole('img', { name: /ranked code search/ })
  await expect(screenshot).toBeVisible()
  await expect.poll(() => screenshot.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Workflow', exact: true }).click()
  await expect(page.locator('#product-workflow')).toBeFocused()
  const trace = page.getByRole('button', { name: /Trace/ })
  await trace.click()
  await expect(trace).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('img', { name: 'Directed dependency neighborhood for the Tomli parser' })).toBeVisible()
  await page.getByRole('link', { name: 'Launch Workbench' }).click()
  await expect(page.getByText(/Public interactive demo/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'hukkin/tomli' })).toBeVisible()
  if (process.env.REPOBRAIN_SCREENSHOTS) await page.screenshot({ path: test.info().outputPath('workspace-overview.png') })
  await expect(page.getByRole('link', { name: 'AI answers' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Code search', exact: true }).click()
  await page.getByLabel('Search query').fill('parse_value')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Search results' })).toContainText('_parser.py')
  if (process.env.REPOBRAIN_SCREENSHOTS) await page.screenshot({ path: test.info().outputPath('code-search.png') })
  await page.getByRole('link', { name: 'Open in source explorer' }).click()
  const evidence = page.getByRole('region', { name: 'Evidence inspector' })
  await expect(evidence).toContainText('parse_value')
  await expect(evidence.getByRole('link', { name: 'GitHub' })).toHaveAttribute('href', new RegExp(bundle.snapshot.commit_sha))
  await page.reload()
  await expect(evidence).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  if (process.env.REPOBRAIN_SCREENSHOTS) await page.screenshot({ path: test.info().outputPath('mobile-source.png') })
  await page.getByRole('button', { name: 'Use dark theme' }).click()
  await page.getByRole('link', { name: 'Dependency graph' }).click()
  await page.getByLabel('Exact file path').fill('src/tomli/_parser.py')
  await page.getByLabel('Node kind').selectOption('module')
  await page.getByRole('button', { name: 'Apply filters' }).click()
  await page.getByRole('button', { name: /tomli\._parser.*_parser\.py/ }).click()
  await page.getByText(/Text view/).click()
  await expect(page.locator('.text-graph').getByText('CONTAINS →', { exact: true }).first()).toBeVisible()
  if (process.env.REPOBRAIN_SCREENSHOTS) await page.screenshot({ path: test.info().outputPath('mobile-dependency-graph.png') })
  await page.getByRole('link', { name: 'Research & evaluation' }).click()
  await expect(page.getByRole('table')).toBeVisible()
  await page.getByRole('link', { name: 'Back to landing page' }).click()
  await expect(page.getByRole('link', { name: 'Launch Workbench' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  expect(external).toEqual([])
})

test.describe('browser GitHub import', () => {
  const sha = 'a'.repeat(40)
  const treeSha = 'b'.repeat(40)
  const base = 'https://api.github.com/repos/example/python-project'
  const raw = 'https://raw.githubusercontent.com/example/python-project/' + sha
  const code = 'def parse_value():\n    return 42\n'
  const blob = createHash('sha1').update('blob ' + Buffer.byteLength(code) + '\0').update(code).digest('hex')
  const binary = Buffer.from([0, 65])
  const binarySha = createHash('sha1').update('blob 2\0').update(binary).digest('hex')
  const license = { path: 'LICENSE', sha: createHash('sha1').update('blob 3\0MIT').digest('hex'), type: 'blob', mode: '100644' }
  const entries = [
    license,
    { path: 'read.py', type: 'blob', mode: '100644', size: Buffer.byteLength(code), sha: blob },
    { path: 'binary.py', type: 'blob', mode: '100644', size: binary.length, sha: binarySha },
    { path: 'link.py', type: 'blob', mode: '120000' },
    { path: 'vendor', type: 'commit', mode: '160000' },
    { path: 'oversized.py', type: 'blob', mode: '100644', size: 131073 },
  ]

  test.beforeEach(async ({ page }) => {
    await page.route('https://api.github.com/**', async (route) => {
      const url = route.request().url()
      if (url === base) await route.fulfill({ json: { private: false, full_name: 'example/python-project', default_branch: 'main' } })
      else if (url === base + '/commits/main') await route.fulfill({ json: { sha, commit: { tree: { sha: treeSha } } } })
      else if (url === base + '/git/trees/' + treeSha + '?recursive=1') await route.fulfill({ json: { truncated: false, tree: entries } })
      else if (url === base + '/license?ref=' + sha) await route.fulfill({ json: {
        path: license.path, sha: license.sha, encoding: 'base64', content: 'TUlU', license: { spdx_id: 'MIT' },
      } })
      else await route.abort()
    })
    await page.route('https://raw.githubusercontent.com/**', async (route) => {
      if (route.request().url() === raw + '/read.py') await route.fulfill({ body: code, contentType: 'text/plain' })
      else if (route.request().url() === raw + '/binary.py') await route.fulfill({ body: binary })
      else await route.abort()
    })
    await page.goto('./')
    await page.getByRole('link', { name: 'Explore a GitHub repository' }).click()
  })

  test('pins and shows partial coverage, then searches and reads imported source', async ({ page }) => {
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import repository' }).click()
    await expect(page.getByRole('heading', { name: 'Partial repository coverage' })).toBeVisible()
    await expect(page.getByText('Symlinks and submodules · 2')).toBeVisible()
    await expect(page.getByText('File size limit · 1')).toBeVisible()
    await expect(page.getByText('Non-UTF-8, binary or Git LFS files · 1')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Pinned license file' })).toHaveAttribute('href', new RegExp(sha))
    await expect(page.getByRole('link', { name: 'Dependency graph' })).toHaveCount(0)
    await page.getByRole('link', { name: 'Code search', exact: true }).click()
    await page.getByLabel('Search query').fill('parse_value')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await page.getByRole('link', { name: 'Open in source explorer' }).click()
    await expect(page.getByRole('button', { name: 'read.py' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Evidence inspector' })).toContainText('return 42')
  })

  test('rejects invalid input without contacting GitHub', async ({ page }) => {
    let requests = 0
    page.on('request', request => { if (request.url().startsWith('https://api.github.com/')) requests++ })
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project/tree/main')
    await page.getByRole('button', { name: 'Import repository' }).click()
    await expect(page.getByRole('alert')).toContainText('repository URL only')
    expect(requests).toBe(0)
  })

  for (const [label, path, reply, message] of [
    ['redirect', base, { status: 302, headers: { location: 'https://example.org/' } }, /redirected/],
    ['quota exhaustion', base, { status: 403, headers: { 'x-ratelimit-remaining': '0', 'access-control-expose-headers': 'x-ratelimit-remaining' } }, /rate limit reached/],
    ['truncated tree', base + '/git/trees/' + treeSha + '?recursive=1', { json: { truncated: true, tree: [] } }, /incomplete or too large/],
  ] as const) {
    test('reports ' + label, async ({ page }) => {
      await page.route(path, route => route.fulfill(reply))
      await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
      await page.getByRole('button', { name: 'Import repository' }).click()
      await expect(page.getByRole('alert')).toContainText(message)
    })
  }

  test('rejects a source response larger than its byte budget', async ({ page }) => {
    await page.route(raw + '/read.py', route => route.fulfill({ body: 'x'.repeat(131073) }))
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import repository' }).click()
    await expect(page.getByRole('alert')).toContainText('exceeded the import limit')
  })

  test('reports a network failure', async ({ page }) => {
    await page.route(base, route => route.abort())
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import repository' }).click()
    await expect(page.getByRole('alert')).toContainText('could not be reached')
  })

  test('cancels an in-flight request and permits retry', async ({ page }) => {
    await page.route(base, () => undefined, { times: 1 })
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import repository' }).click()
    await page.getByRole('button', { name: 'Cancel import' }).click()
    await expect(page.getByRole('button', { name: 'Import repository' })).toBeEnabled()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await page.getByRole('button', { name: 'Import repository' }).click()
    await expect(page.getByRole('heading', { name: 'Partial repository coverage' })).toBeVisible()
  })
})
