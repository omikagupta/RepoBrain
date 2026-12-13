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
