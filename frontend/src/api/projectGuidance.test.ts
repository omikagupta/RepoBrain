import { expect, test } from 'vitest'
import { projectGuidance } from './projectGuidance'

const commitSha = 'a'.repeat(40)
const files = (input: Record<string, string>) => ({
  commitSha, files: Object.fromEntries(Object.entries(input).map(([path, text]) => [path, { text, sha256: 'b'.repeat(64) }])),
})

test('keeps nested testing in its contribution branch and resets at a setup sibling', () => {
  const data = files({ 'README.md': '## Contributing\n### Local conventions\n#### Testing\nTest changes before submitting.\n' +
    '### Pull requests\nDescribe the change.\n## Installation\nUse a dedicated environment.\n' +
    '## Team notes\n### Testing\nCheck the installed application.' })
  const guide = projectGuidance(data, commitSha)!
  expect(guide.contribution.map(entry => [entry.title, entry.heading])).toEqual([
    ['Contributing', 1], ['Testing', 3], ['Pull requests', 5],
  ])
  expect(guide.setup.map(entry => [entry.title, entry.heading])).toEqual([['Installation', 7], ['Testing', 10]])
})

test('cites bare command examples without quoting them, including unsupported HTML containers', () => {
  const data = files({ 'README.md': '## Testing\nnpm test\npython tooling.py\n\n<form>\n## Installation\nHidden text\n</form>' })
  const guide = projectGuidance(data, commitSha)!
  expect(guide.setup).toEqual([expect.objectContaining({
    title: 'Testing', heading: 1, command: { start: 2, end: 2 },
  })])
  expect(guide.setup[0].excerpt).toBeUndefined()
})

test('maps exact pinned-installation and contribution ranges while keeping fenced commands source-only', () => {
  const data = files({
    'README.md': '## Installation<a name="installation"></a>\r\n\r\n' +
      'Use a supported Python environment.\r\nAsk your administrator about workstation restrictions.\r\n\r\n' +
      '```bash\r\npip install sample\r\npython -m sample\r\n```\r\n' +
      '## Contributing\r\n### Testing\r\nInclude a regression test with each fix.',
    '.github/CONTRIBUTING.md': '# Pull requests\nDescribe the reason for the change.',
  })
  const guide = projectGuidance(data, commitSha)!
  expect(guide.setup).toEqual([expect.objectContaining({
    title: 'Installation', heading: 1,
    excerpt: { start: 3, end: 4, text: 'Use a supported Python environment.\nAsk your administrator about workstation restrictions.' },
    command: { start: 7, end: 8 },
  })])
  expect(guide.contribution.map(({ title, path, heading }) => [title, path, heading])).toEqual([
    ['Pull requests', '.github/CONTRIBUTING.md', 1], ['Contributing', 'README.md', 10], ['Testing', 'README.md', 11],
  ])
})

test('ignores headings inside comments, HTML, and incomplete fences, and omits untrusted text', () => {
  const data = files({ 'README.md': '<!--\n## Installation\nHidden\n-->\n<script>\n## Testing\n</script>\n' +
    '## Setup ideas\nThis is ambiguous.\n## Local development\n[Click](javascript:alert(1))\nThis continues the unsafe paragraph.\nRun sudo rm -rf /\n' +
    '~~~sh\n## Prerequisites\nThis heading is inside an incomplete fence.' })
  const guide = projectGuidance(data, commitSha)!
  expect(guide.setup.map(({ title, excerpt }) => [title, excerpt])).toEqual([['Local development', undefined]])
  expect(guide.contribution).toEqual([])
})

test('keeps conflicting instructions separate and bounds output to retained supported documents', () => {
  const data = files({ 'README.md': '## Testing\nRun the fast suite first.\n'.repeat(7),
    'CONTRIBUTING.md': '## Testing\nRun the complete suite before submitting.',
    'package.json': '{"invalid":' })
  const guide = projectGuidance(data, commitSha)!
  expect(guide.setup).toHaveLength(6)
  expect(guide.setup.map(entry => entry.heading)).toEqual([1, 3, 5, 7, 9, 11])
  expect(guide.contribution[0].excerpt?.text).toBe('Run the complete suite before submitting.')
  expect(guide.truncated).toBe(true)
  expect(projectGuidance(data, 'different')).toBeUndefined()
  expect(projectGuidance(files({ 'README.md': 'x'.repeat(32769) }), commitSha)).toBeUndefined()
  expect(projectGuidance(undefined, commitSha)).toBeUndefined()
})
