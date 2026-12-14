import type { GraphEdge, GraphNode, GraphSummary } from './contracts'
import type { ImportedSnapshot } from './githubImport'

const pythonProfile = { analyzer: 'python-tree-sitter-v2', scope: 'bounded-python-v1' } as const
const combinedProfile = { analyzer: 'python-js-ts-tree-sitter-v2', scope: 'bounded-python-js-ts-v1' } as const
const javaProfile = { analyzer: 'python-js-ts-java-tree-sitter-v2', scope: 'bounded-python-js-ts-java-v1' } as const
const cProfile = { analyzer: 'browser-multilang-tree-sitter-v2', scope: 'bounded-python-js-ts-java-c-cpp-v1' } as const
type BrowserProfile = typeof pythonProfile | typeof combinedProfile | typeof javaProfile | typeof cProfile
export type AnalysisBudget = { visits: number }

export function cDialect(path: string) {
  if (path.endsWith('.c')) return 'c'
  if (path.endsWith('.h')) return 'header'
  if (/\.(?:cc|cpp|cxx|hpp|hh)$/.test(path)) return 'cpp'
}

export function sourceLanguage(path: string) {
  if (path.endsWith('.py')) return 'python'
  if (/\.jsx?$/.test(path)) return 'javascript'
  if (path.endsWith('.tsx')) return 'tsx'
  if (path.endsWith('.ts')) return 'typescript'
  if (path.endsWith('.java')) return 'java'
  return cDialect(path)
}

export function browserProfile(files: ImportedSnapshot['files']): BrowserProfile {
  if (Object.keys(files).some(cDialect)) return cProfile
  const languages = Object.keys(files).map(sourceLanguage)
  if (languages.includes('java')) return javaProfile
  return languages.every(language => language === 'python') ? pythonProfile : combinedProfile
}
export const graphLimits = { nodes: 2000, edges: 1500, visits: 150_000, diagnostics: 200 }
export type DiagnosticKind = 'syntax' | 'ambiguous' | 'unsupported' | 'unresolved' | 'external'
export interface AnalysisDiagnostic { path: string; line: number; kind: DiagnosticKind; detail: string }
export interface BrowserAnalysis {
  summary: GraphSummary
  nodes: GraphNode[]
  edges: GraphEdge[]
  diagnostics: AnalysisDiagnostic[]
}
export type BrowserSnapshot = ImportedSnapshot & BrowserProfile & { key: string; analysis: BrowserAnalysis }

export function browserKey(snapshot: ImportedSnapshot['snapshot'], profile: BrowserProfile) {
  return [snapshot.repository.toLowerCase(), snapshot.commit_sha, profile.scope, profile.analyzer].join(':')
}
