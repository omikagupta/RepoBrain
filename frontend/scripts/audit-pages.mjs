/* global window, navigator, document */
import assert from 'node:assert/strict'
import console from 'node:console'
import process from 'node:process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { URL } from 'node:url'
import { chromium, firefox, webkit } from 'playwright'

const base = process.env.REPOBRAIN_AUDIT_URL ?? 'https://omikagupta.github.io/RepoBrain/'
const output = process.env.REPOBRAIN_AUDIT_SCREENSHOTS
const axePath = process.env.REPOBRAIN_AUDIT_AXE
const sample = '#/snapshots/01e264db-2c6c-4de9-93f1-4cd79051c3c0'
const engines = { chrome: [chromium, 'chrome'], edge: [chromium, 'msedge'], firefox: [firefox], webkit: [webkit] }
const selected = (process.env.REPOBRAIN_AUDIT_BROWSERS ?? 'chrome').split(',')
const number = value => Math.round(value)
if (output) await mkdir(output, { recursive: true })

async function screenshot(locator, name) {
  if (output) await locator.screenshot({ path: join(output, name + '.png') })
}

async function scan(page, name) {
  if (!axePath) return undefined
  await page.addScriptTag({ path: axePath })
  const violations = await page.evaluate(async () => {
    const result = await window.axe.run({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })
    return result.violations.map(item => ({ id: item.id, impact: item.impact, nodes: item.nodes.map(node => node.target) }))
  })
  return { page: name, violations }
}

async function sampleJourney(page, label, audit, diagnostics) {
  const result = { label, timingsMs: {}, scans: [] }
  const outside = []
  page.on('request', request => {
    if (new URL(request.url()).origin !== new URL(base).origin) outside.push(new URL(request.url()).origin)
  })
  const sampleLink = page.getByRole('link', { name: 'Explore a sample project', exact: true }).first()
  let start = performance.now()
  await page.goto(base)
  await sampleLink.waitFor()
  result.timingsMs.homeCold = number(performance.now() - start)
  start = performance.now()
  await page.reload()
  await sampleLink.waitFor()
  result.timingsMs.homeWarm = number(performance.now() - start)
  if (audit) result.scans.push(await scan(page, 'home'))
  start = performance.now()
  await sampleLink.click()
  await page.getByRole('link', { name: 'Learn this repository' }).click()
  await page.getByRole('heading', { name: 'Learn hukkin/tomli' }).waitFor()
  result.timingsMs.sampleLearn = number(performance.now() - start)
  assert.match(await page.locator('blockquote').first().textContent(), /TOML parser/)
  const structure = page.getByRole('region', { name: 'Repository structure' })
  for (const name of ['src/', 'tomli/', '_parser.py']) {
    await structure.getByRole('link', { name, exact: true }).focus()
    await page.keyboard.press('Enter')
  }
  const connections = page.getByRole('region', { name: 'How files connect' })
  if (audit) result.scans.push(await scan(page, 'learn'))
  if (audit) await screenshot(page.locator('.learn-structure'), label + '-connections')
  await connections.getByRole('link', { name: 'Read the import statement src/tomli/_parser.py:13' }).click()
  const source = page.getByRole('region', { name: 'Evidence inspector' })
  await source.waitFor()
  assert.match(await source.innerText(), /from \._re import/)
  if (audit) result.scans.push(await scan(page, 'source'))
  await page.getByRole('link', { name: 'Back to file connections in Learn' }).click()
  const modes = page.getByRole('navigation', { name: 'Repository modes' })
  await modes.getByRole('link', { name: 'Analyse', exact: true }).click()
  start = performance.now()
  await page.getByRole('region', { name: 'Analysis tools' }).getByRole('link', { name: /Dependency graph/ }).click()
  await page.getByRole('heading', { name: 'Dependency graph', exact: true }).waitFor()
  result.timingsMs.graphPage = number(performance.now() - start)
  await page.goto(base + sample + '/learn?file=src%2Ftomli%2F_parser.py')
  const graphLink = page.getByRole('link', { name: 'Explore this file in Analyse graph' })
  await graphLink.waitFor()
  start = performance.now()
  await graphLink.click()
  await page.locator('.graph-canvas canvas').first().waitFor()
  result.timingsMs.graphCanvas = number(performance.now() - start)
  if (audit) result.scans.push(await scan(page, 'graph'))
  await modes.getByRole('link', { name: 'Analyse', exact: true }).click()
  await page.getByRole('region', { name: 'Analysis tools' }).getByRole('link', { name: /Code search/ }).click()
  await page.getByLabel('Search query').fill('parse_value')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await page.getByRole('region', { name: 'Search results' }).getByText(/_parser\.py/).first().waitFor()
  await modes.getByRole('link', { name: 'Learn', exact: true }).click()
  const step = page.getByRole('checkbox', { name: /documented project purpose/ })
  await step.focus()
  await page.keyboard.press('Space')
  await page.getByText('1 of 5 steps marked complete.', { exact: true }).waitFor()
  await page.getByRole('link', { name: 'Jump to Getting Started' }).click()
  const guide = page.getByRole('region', { name: 'Getting Started' })
  assert.match(await guide.getByRole('link', { name: 'README.md:51' }).getAttribute('href'), /#L51$/)
  if (audit) await screenshot(guide, label + '-getting-started')
  await page.reload()
  await step.waitFor()
  assert.equal(await step.isChecked(), true)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false)
  assert.deepEqual(outside, [])
  if (diagnostics) {
    const session = await page.context().newCDPSession(page)
    await session.send('Performance.enable')
    const metrics = (await session.send('Performance.getMetrics')).metrics
    result.usedHeapBytes = Math.round(metrics.find(metric => metric.name === 'JSHeapUsedSize')?.value ?? 0)
    await session.detach()
  }
  return result
}

async function realImport(page, result) {
  await page.goto(base + '#/import')
  await page.getByLabel('Public GitHub repository URL').fill('https://github.com/psf/black')
  const start = performance.now()
  await page.getByRole('button', { name: 'Import and analyse' }).click()
  await page.getByRole('link', { name: 'Learn this repository' }).waitFor({ timeout: 65_000 })
  result.timingsMs.realBlackImport = number(performance.now() - start)
  await page.getByRole('link', { name: 'Learn this repository' }).click()
  await page.getByRole('heading', { name: 'Learn psf/black' }).waitFor()
  const step = page.getByRole('checkbox', { name: /saved folders and languages/ })
  await step.waitFor()
  assert.equal(await step.isChecked(), false)
  await step.click()
  await page.getByText(/^1 of \d+ steps marked complete\.$/).waitFor()
  result.storage = await page.evaluate(async () => {
    const estimate = await navigator.storage.estimate()
    return { usage: estimate.usage, quota: estimate.quota }
  })
  result.importUrl = page.url()
}

let failed = false
for (const name of selected) {
  const [engine, channel] = engines[name]
  const profile = await mkdtemp(join(tmpdir(), 'repobrain-audit-'))
  let context
  try {
    const launch = () => engine.launchPersistentContext(profile, { channel, viewport: { width: 1440, height: 950 }, reducedMotion: 'reduce' })
    context = await launch()
    let page = context.pages()[0] ?? await context.newPage()
    const result = await sampleJourney(page, name + '-desktop', name === 'chrome', name === 'chrome')
    result.version = context.browser()?.version() ?? await page.evaluate(() => navigator.userAgent)
    if (name === 'chrome' && process.env.REPOBRAIN_AUDIT_REAL === '1') await realImport(page, result)
    await context.close()
    context = await launch()
    page = context.pages()[0] ?? await context.newPage()
    await page.goto(result.importUrl ?? base + sample + '/learn')
    const saved = page.getByRole('checkbox', { name: result.importUrl ? /saved folders and languages/ : /documented project purpose/ })
    await saved.waitFor()
    assert.equal(await saved.isChecked(), true)
    if (result.importUrl) {
      await page.getByRole('link', { name: 'My repositories', exact: true }).click()
      page.once('dialog', dialog => dialog.accept())
      await page.getByRole('button', { name: 'Delete psf/black' }).click()
      await page.getByText('No saved imports yet.').waitFor()
      await page.goto(result.importUrl)
      await page.getByText(/This snapshot is not available/).waitFor()
      await page.goto(base + sample + '/learn')
      const tomli = page.getByRole('checkbox', { name: /documented project purpose/ })
      await tomli.waitFor()
      assert.equal(await tomli.isChecked(), true)
    }
    if (name === 'chrome') {
      const mobile = await engine.launch({ channel })
      try {
        const mobilePage = await mobile.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
        result.mobile = await sampleJourney(mobilePage, 'chrome-mobile', true, false)
      } finally { await mobile.close() }
    }
    console.log(JSON.stringify({ browser: name, result }))
  } catch (error) {
    failed = true
    console.error(JSON.stringify({ browser: name, error: String(error) }))
  } finally {
    await context?.close()
    await rm(profile, { recursive: true, force: true })
  }
}
if (failed) process.exitCode = 1
