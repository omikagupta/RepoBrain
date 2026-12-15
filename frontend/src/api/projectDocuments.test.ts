import { expect, test } from 'vitest'
import { documentationEvidence, documentLimits, validProjectDocuments, type ProjectDocuments } from './projectDocuments'

const commitSha = 'a'.repeat(40)
const document = (text: string) => ({ text, sha256: 'b'.repeat(64) })

test('derives only documentation-backed purpose, folder descriptions and supported declarations', () => {
  const documents = { commitSha, files: {
    'README.md': document('# Example\r\n<!--\r\nThis is a false purpose.\r\n-->\r\n> _Example_ is a tool for checking text. Follow-up clause.\r\n' +
      '## Repository structure\r\n- `src/` — Contains examples of the parser.\r\n- `absent/` — Contains an unretained folder.'),
    'package.json': document('{"dependencies":{"react":"^19","unknown":"1"},"devDependencies":{"vite":"^7"}}'),
    'pyproject.toml': document('[build-system]\nbuild-backend = "flit_core.buildapi"'),
  } }
  const evidence = documentationEvidence(documents, ['src/main.py', 'tests/test_main.py'])
  expect(evidence.purpose).toEqual({ path: 'README.md', line: 5, text: 'Example is a tool for checking text.' })
  expect(evidence.technologies.map(item => [item.name, item.declaration])).toEqual([
    ['React', 'dependencies.react'], ['Vite', 'devDependencies.vite'], ['flit_core', '[build-system].build-backend = flit_core.buildapi'],
  ])
  expect(evidence.folders).toEqual([
    { name: 'src', path: 'src/main.py', description: { path: 'README.md', line: 7, text: 'Contains examples of the parser.' } },
    { name: 'tests', path: 'tests/test_main.py', description: undefined },
  ])
})

test('unknown purpose and unsupported or malformed manifests do not create claims', () => {
  const documents = { commitSha, files: {
    'README.md': document('# Example\n[This is a tool](https://example.invalid)\n~~~\nThis is a false purpose.\n~~~'),
    'package.json': document('{"dependencies":{"react":'),
    'pyproject.toml': document('[project]\nname = """\n[build-system]\nbuild-backend = "flit_core.buildapi"\n"""'),
  } }
  expect(documentationEvidence(documents, []).purpose).toBeUndefined()
  expect(documentationEvidence(documents, []).technologies).toEqual([])
  expect(documentationEvidence(undefined, ['file.py']).readme).toBeUndefined()
})

test('rejects mismatched commits, non-allowlisted paths and byte-budget violations', () => {
  const docs: ProjectDocuments = { commitSha, files: { 'README.md': document('A short line') } }
  expect(validProjectDocuments(docs, commitSha)).toBe(true)
  expect(validProjectDocuments(docs, 'c'.repeat(40))).toBe(false)
  expect(validProjectDocuments({ ...docs, files: { 'docs/README.md': document('Text') } }, commitSha)).toBe(false)
  expect(validProjectDocuments({ ...docs, files: { 'README.md': document('é'.repeat(documentLimits.fileBytes)) } }, commitSha)).toBe(false)
  const large = document('x'.repeat(documentLimits.fileBytes))
  expect(validProjectDocuments({ ...docs, files: {
    'README.md': large, 'CONTRIBUTING.md': large, 'package.json': large, 'pyproject.toml': large, 'pom.xml': large,
  } }, commitSha)).toBe(false)
})
