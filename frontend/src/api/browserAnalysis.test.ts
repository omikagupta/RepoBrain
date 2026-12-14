import { expect, it } from 'vitest'
import { browserKey, browserProfile, sourceLanguage } from './browserAnalysis'

const snapshot = {
  snapshot_id: '00000000-0000-4000-8000-000000000001',
  repository: 'Example/Repo',
  commit_sha: 'a'.repeat(40),
}
const file = { text: '', sha256: 'b'.repeat(64) }

it('preserves the released Python key and versions mixed analysis separately', () => {
  const python = browserProfile({ 'module.py': file })
  const mixed = browserProfile({ 'module.py': file, 'module.tsx': file })
  const java = browserProfile({ 'module.py': file, 'module.tsx': file, 'Main.java': file })
  const native = browserProfile({ 'Main.java': file, 'main.c': file })
  expect(browserKey(snapshot, python)).toBe('example/repo:' + snapshot.commit_sha + ':bounded-python-v1:python-tree-sitter-v2')
  expect(browserKey(snapshot, mixed)).toBe('example/repo:' + snapshot.commit_sha + ':bounded-python-js-ts-v1:python-js-ts-tree-sitter-v2')
  expect(browserKey(snapshot, java)).toBe('example/repo:' + snapshot.commit_sha + ':bounded-python-js-ts-java-v1:python-js-ts-java-tree-sitter-v2')
  expect(browserKey(snapshot, native)).toBe('example/repo:' + snapshot.commit_sha + ':bounded-python-js-ts-java-c-cpp-v1:browser-multilang-tree-sitter-v2')
})

it('selects C, C++ and dual-dialect headers using the supported extensions', () => {
  expect(['a.c', 'a.h', 'a.cc', 'a.cpp', 'a.cxx', 'a.hpp', 'a.hh', 'a.inc'].map(sourceLanguage))
    .toEqual(['c', 'header', 'cpp', 'cpp', 'cpp', 'cpp', 'cpp', undefined])
})

it('selects only the supported source dialects', () => {
  expect(['app.js', 'app.jsx', 'app.ts', 'app.tsx', 'app.py', 'Main.java', 'app.mjs', 'app.json'].map(sourceLanguage))
    .toEqual(['javascript', 'javascript', 'typescript', 'tsx', 'python', 'java', undefined, undefined])
})
