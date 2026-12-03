import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

test('uploads private Python source and opens its graph and source', async ({ page }) => {
  await page.goto('/projects')
  const form = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Upload a private ZIP' }) })
  await form.getByLabel('Project name').fill('Synthetic ZIP')
  await form.locator('input[type=file]').setInputFiles({
    name: 'sample.zip', mimeType: 'application/zip',
    buffer: readFileSync(fileURLToPath(new URL('./fixtures/sample.zip', import.meta.url))),
  })
  await form.getByRole('button', { name: 'Upload ZIP' }).click()
  const row = page.getByRole('article').filter({ hasText: 'Synthetic ZIP' })
  await expect(row.getByRole('link', { name: 'Open workbench' })).toBeVisible({ timeout: 20_000 })
  await capture(page, 'zip-project')
  await row.getByRole('link', { name: 'Open workbench' }).click()
  await expect(page.getByText('Private upload SHA-256')).toBeVisible()
  await page.getByRole('link', { name: 'Project Understander' }).click()
  await expect(page.getByRole('button', { name: 'Generate AI Explanation' })).toHaveCount(0)
  await page.getByRole('region', { name: 'Classes and functions' })
    .getByRole('link', { name: 'main.py:1' }).click()
  await expect(page.getByRole('region', { name: 'Evidence inspector' })).toContainText('example')
  await expect(page.getByRole('region', { name: 'Evidence inspector' }).getByRole('link', { name: 'GitHub' })).toHaveCount(0)
  await capture(page, 'zip-source')
  await page.getByRole('link', { name: 'Learning', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Generate Lesson' })).toHaveCount(0)
  await page.getByRole('navigation', { name: 'Lessons' }).getByRole('link', { name: 'Classes and functions' }).click()
  await page.getByRole('region', { name: 'Classes and functions' }).getByRole('link', { name: 'main.py:1' }).click()
  await expect(page.getByRole('region', { name: 'Evidence inspector' })).toContainText('example')
  await expect(page.getByRole('region', { name: 'Evidence inspector' }).getByRole('link', { name: 'GitHub' })).toHaveCount(0)
})

test('imports a fixture repository and reopens the project after refresh', async ({ page }) => {
  await page.goto('/projects')
  await page.getByLabel('GitHub repository').fill('https://github.com/sample/browser-project')
  await page.getByRole('button', { name: 'Create project' }).click()
  const project = page.getByRole('article').filter({ hasText: 'sample/browser-project' })
  await expect(project.getByRole('link', { name: 'Open workbench' })).toBeVisible({ timeout: 20_000 })
  await page.reload()
  await expect(project).toContainText('Ready')
  await capture(page, 'projects')
  await project.getByRole('link', { name: 'Open workbench' }).click()
  await expect(page.getByRole('heading', { name: 'sample/browser-project' })).toBeVisible()
  await expect(page.getByText('python-lines-v1', { exact: true })).toBeVisible()
})
import type { Page } from '@playwright/test'

const id = '9bdaf39e-b9e0-4acf-89a5-0bfcdda66f53'
const artifacts = process.env.REPOBRAIN_SCREENSHOTS
async function capture(page: Page, name: string) {
  if (!artifacts) return
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: artifacts + '/' + name + '.png', fullPage: true })
}
test('production frontend through real FastAPI and PostgreSQL', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/repositories')
  await page.getByLabel('Snapshot UUID').fill(id)
  await page.getByRole('button', { name: 'Open snapshot' }).click()
  await expect(page.getByText('Graph nodes', { exact: true })).toBeVisible()
  await expect(page.getByText('cosine-exact-v1', { exact: true })).toBeVisible()
  await capture(page, 'overview')

  await page.getByRole('link', { name: 'Code search', exact: true }).click()
  await page.getByLabel('Search query').fill('read_file')
  await page.getByLabel('Retrieval mode').selectOption('lexical')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Search results' })).toContainText('reader.py')
  await capture(page, 'search')

  await page.getByRole('link', { name: 'Dependency graph' }).click()
  await page.getByRole('button', { name: /app\s*app\.py/ }).click()
  await page.getByText(/Text view/).click()
  await expect(page.locator('.edge-list')).toContainText('IMPORTS')
  await expect(page.locator('.graph-canvas canvas').first()).toBeVisible()
  await capture(page, 'graph')

  await page.getByRole('link', { name: 'Learning', exact: true }).click()
  await page.getByRole('link', { name: 'Next lesson' }).click()
  const architecture = page.getByRole('region', { name: 'Architecture' })
  await architecture.getByLabel('Learning level').selectOption('advanced')
  const lessonRequest = page.waitForRequest((request) => request.url().endsWith('/learning/generate'))
  await architecture.getByRole('button', { name: 'Generate Lesson' }).click()
  expect((await lessonRequest).postDataJSON()).toEqual({ unit: 'architecture', difficulty: 'advanced' })
  await architecture.getByText('What does app import? · Reveal answer').click()
  await expect(architecture.getByText('It imports read_file.')).toBeVisible()
  await expect(architecture.getByRole('region', { name: 'Generated lesson' }).getByRole('link', { name: /app.py:/ }).first()).toBeVisible()
  await architecture.getByRole('link', { name: 'app.py:1', exact: true }).first().click()
  await expect(page.getByRole('region', { name: 'Evidence inspector' })).toContainText('read_file')

  await page.getByRole('link', { name: 'Project Understander' }).click()
  await page.getByRole('button', { name: 'Generate AI Explanation' }).click()
  const explanation = page.getByRole('region', { name: 'AI explanation' })
  await expect(explanation).toContainText('The entry module imports read_file from reader.')
  await explanation.getByRole('link', { name: /^app\.py:/ }).click()
  await expect(page.getByRole('region', { name: 'Evidence inspector' })).toContainText('read_file')

  await page.getByRole('link', { name: 'AI answers' }).click()
  await page.getByLabel('Repository question').fill('read_file')
  await page.getByRole('button', { name: 'Ask RepoBrain' }).click()
  await expect(page.getByText('Deterministic test demonstration.')).toBeVisible()
  await page.getByRole('button', { name: /^E\d+$/ }).click()
  const evidence = page.getByRole('region', { name: 'Evidence inspector' })
  await expect(evidence).toContainText('read_file')
  await expect(evidence.getByRole('link', { name: 'GitHub' })).toHaveAttribute('href', /https:\/\/github\.com\/sample\/.*\/blob\/c{40}\/.+\.py#L/)
  await capture(page, 'answer')

  await page.setViewportSize({ width: 390, height: 844 })
  for (const tab of ['Overview', 'Dependency graph', 'AI answers', 'Code search']) {
    await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: tab, exact: true }).click()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  }
  await page.getByLabel('Search query').fill('read_file')
  await page.getByLabel('Retrieval mode').selectOption('lexical')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Search results' })).toContainText('reader.py')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await capture(page, 'mobile-search')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Code search' })).toBeVisible()
  expect(errors).toEqual([])
})
