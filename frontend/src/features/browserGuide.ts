import { sourceLanguage, type BrowserSnapshot, type DiagnosticKind } from '../api/browserAnalysis'

const languages = {
  python: 'Python', javascript: 'JavaScript', typescript: 'TypeScript', tsx: 'TypeScript',
  java: 'Java', c: 'C', cpp: 'C++', header: 'C/C++ headers',
}

export function sourceLanguageLabel(path: string) {
  const language = sourceLanguage(path)
  return language ? languages[language] : undefined
}

function readingRole(path: string) {
  const parts = path.toLowerCase().split('/')
  const filename = parts.at(-1)!
  const name = filename.replace(/\.[^.]+$/, '')
  if (parts.some(part => /^(tests?|__tests__|specs?|examples?|samples?|benchmarks?)$/.test(part)) ||
    /(?:^|[._-])(?:tests?|specs?|examples?|samples?)(?:$|[._-])/.test(name) || /(?:Test|Tests|Spec)\.[^.]+$/.test(path)) {
    return { priority: 0, reason: 'Its path suggests a test, example or supporting fixture.' }
  }
  if (/^(conanfile|setup|conftest)\.py$/.test(filename) ||
    parts.slice(0, -1).some(part => /^(build|cmake|meson|scripts)$/.test(part))) {
    return { priority: 0, reason: 'Its path suggests build or project tooling.' }
  }
  if (/(?:\.d\.ts|\.(?:h|hh|hpp))$/.test(filename)) {
    return { priority: 1, reason: 'The file extension suggests a place to find declarations.' }
  }
  if (/^(main|index|app|__init__|__main__|mod)$/.test(name)) {
    return { priority: 3, reason: 'Its filename follows a common project or package convention.' }
  }
  return { priority: 2, reason: 'This saved source file offers a place to begin reading.' }
}

export function browserGuide(snapshot: Pick<BrowserSnapshot, 'files' | 'analysis'>) {
  const languageCounts = new Map<string, number>()
  const files = Object.keys(snapshot.files).sort().map(path => {
    const label = sourceLanguageLabel(path)
    if (label) languageCounts.set(label, (languageCounts.get(label) ?? 0) + 1)
    return { path, ...readingRole(path), hasSource: !!snapshot.files[path].text.trim(), outgoing: new Set<string>(), incoming: new Set<string>(),
      declaration: undefined as number | undefined, fileNode: undefined as string | undefined,
      outgoingNode: undefined as string | undefined, incomingNode: undefined as string | undefined }
  })
  const byPath = new Map(files.map(file => [file.path, file]))
  const byId = new Map(snapshot.analysis.nodes.map(node => [node.id, node]))
  for (const node of snapshot.analysis.nodes) {
    const file = byPath.get(node.path)
    if (!file) continue
    if (node.kind === 'module') file.fileNode ??= node.id
    if (node.kind !== 'module' && node.start_line != null) {
      file.declaration = Math.min(file.declaration ?? node.start_line, node.start_line)
    }
  }
  for (const edge of snapshot.analysis.edges) {
    if (edge.relationship !== 'IMPORTS') continue
    const source = byId.get(edge.source_id)
    const target = byId.get(edge.target_id)
    if (!source || !target || source.path === target.path) continue
    const from = byPath.get(source.path)
    const to = byPath.get(target.path)
    if (!from || !to) continue
    from.outgoing.add(to.path)
    to.incoming.add(from.path)
    from.outgoingNode ??= source.id
    to.incomingNode ??= target.id
  }

  // Start with implementation files, then prefer an actual cross-file connection.
  // The input path order is the final tie-breaker for otherwise equal candidates.
  const suggestions = files.filter(file => file.hasSource)
    .sort((a, b) => Number(b.priority > 0) - Number(a.priority > 0) ||
      Number(b.outgoing.size + b.incoming.size > 0) - Number(a.outgoing.size + a.incoming.size > 0) ||
      b.outgoing.size - a.outgoing.size || b.incoming.size - a.incoming.size ||
      b.priority - a.priority || Number(b.declaration !== undefined) - Number(a.declaration !== undefined))
    .slice(0, 3)
    .map(({ path, reason, outgoing, incoming, declaration, fileNode, outgoingNode, incomingNode }) => ({
      path, reason, outgoing: outgoing.size, incoming: incoming.size, line: declaration ?? 1,
      connection: outgoingNode ?? incomingNode ?? null,
      fileNode,
    }))
  const diagnostics = snapshot.analysis.diagnostics
  const kinds = new Map<DiagnosticKind, number>()
  for (const item of diagnostics) kinds.set(item.kind, (kinds.get(item.kind) ?? 0) + 1)
  return {
    suggestions,
    languages: [...languageCounts],
    diagnostics: [...kinds],
    shownDiagnostics: diagnostics.length,
    diagnosticTotal: snapshot.analysis.summary.diagnostic_count,
    syntaxFiles: new Set(diagnostics.filter(item => item.kind === 'syntax').map(item => item.path)).size,
  }
}
