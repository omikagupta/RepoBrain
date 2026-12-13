import type { GraphEdge, GraphNode, GraphSummary } from './contracts'
import type { ImportedSnapshot } from './githubImport'

export const analyzerVersion = 'python-tree-sitter-v1'
export const browserScope = 'bounded-python-v1'
export const graphLimits = { nodes: 2000, edges: 1500, visits: 150_000, diagnostics: 200 }
export type DiagnosticKind = 'syntax' | 'ambiguous' | 'unsupported' | 'unresolved'
export interface AnalysisDiagnostic { path: string; line: number; kind: DiagnosticKind; detail: string }
export interface BrowserAnalysis {
  summary: GraphSummary
  nodes: GraphNode[]
  edges: GraphEdge[]
  diagnostics: AnalysisDiagnostic[]
}
export interface BrowserSnapshot extends ImportedSnapshot {
  key: string
  analyzer: typeof analyzerVersion
  scope: typeof browserScope
  analysis: BrowserAnalysis
}

export function browserKey(snapshot: ImportedSnapshot['snapshot']) {
  return [snapshot.repository.toLowerCase(), snapshot.commit_sha, browserScope, analyzerVersion].join(':')
}
