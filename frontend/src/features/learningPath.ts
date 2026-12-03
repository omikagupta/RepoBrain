import type { EvidenceSpan, LearningUnit, Understanding } from '../api/contracts'

type Evidence = EvidenceSpan & { text: string; modules?: string[]; symbol?: string }
type Lesson = {
  id: LearningUnit
  title: string
  objective: string
  explanation: string
  inference?: boolean
  evidence: Evidence[]
}

export function learningPath(data: Understanding): Lesson[] {
  const file = (path: string): Evidence => ({ path, line: 1, text: path })
  const edges = data.relationships.map((edge) => ({
    ...edge,
    text: `${edge.source} → ${edge.target} (${edge.relationship})`,
    modules: [edge.source, edge.target],
  }))
  return [
    { id: 'overview', title: 'Project overview', objective: 'Orient yourself in the stored Python source.',
      explanation: `This snapshot contains ${data.file_count} stored files. Module docstrings describe individual files. Overall project purpose may require more evidence.`,
      evidence: data.descriptions },
    { id: 'architecture', title: 'Architecture', objective: 'Trace the boundaries between components.',
      explanation: `The static graph records ${data.node_count} nodes and ${data.edge_count} edges, with ${data.diagnostics} diagnostics. The links below show sampled resolved imports.`,
      evidence: edges },
    { id: 'entry', title: 'Entry points', objective: 'Find plausible starting files.',
      explanation: 'Conventional filenames suggest starting points. Deployment and invocation details remain unknown.',
      inference: true, evidence: data.entry_candidates.map((span) => ({ ...span, text: span.path })) },
    { id: 'dependencies', title: 'Modules and dependencies', objective: 'Read import sites and trace local dependencies.',
      explanation: 'Source imports show names referenced by Python code. Resolved graph edges connect local components. Installed package versions are unknown.',
      evidence: [...edges, ...data.imports] },
    { id: 'files', title: 'Important files', objective: 'Read entry candidates and import sites first.',
      explanation: 'The suggested order starts with conventional entry files, then files with resolved dependencies, then other stored paths in inventory order.',
      inference: true, evidence: [...new Set([...data.entry_candidates.map((span) => span.path), ...edges.map((span) => span.path), ...data.files])].map(file) },
    { id: 'symbols', title: 'Classes and functions', objective: 'Inspect the definitions that make up each component.',
      explanation: 'The AST identifies these definitions at their recorded source locations.',
      evidence: data.symbols.flatMap((symbol) => symbol.start_line == null ? [] : [{
        path: symbol.path, line: symbol.start_line, text: symbol.kind, symbol: symbol.qualified_name,
      }]) },
    { id: 'flow', title: 'Inferred execution flow', objective: 'Separate static dependency direction from runtime behavior.',
      explanation: 'Follow each importer to its imported component as a reading exercise. Import edges alone cannot establish execution order, call sequences, or whether a branch runs.',
      inference: true, evidence: edges },
  ]
}

export function sourceCitation(id: string, { path, line }: EvidenceSpan) {
  return '/snapshots/' + id + '/source?' + new URLSearchParams({ path, line: String(line) })
}
