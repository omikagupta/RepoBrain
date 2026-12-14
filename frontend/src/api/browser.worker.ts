import { sourceLanguage, type BrowserAnalysis } from './browserAnalysis'
import { importLimits, type ImportedSnapshot } from './githubImport'

async function analyze(input: ImportedSnapshot): Promise<BrowserAnalysis> {
  const python: ImportedSnapshot['files'] = Object.create(null)
  const scripts: ImportedSnapshot['files'] = Object.create(null)
  const entries = Object.entries(input.files)
  if (entries.length > importLimits.files) throw Error('Too many files for browser analysis.')
  let bytes = 0
  const encoder = new TextEncoder()
  for (const [path, file] of entries) {
    const language = sourceLanguage(path)
    if (!language) throw Error('Unsupported file format.')
    const size = encoder.encode(file.text).length
    bytes += size
    if (size > importLimits.fileBytes || bytes > importLimits.totalBytes) throw Error('Source exceeds the browser analysis byte limit.')
    const selected = language === 'python' ? python : scripts
    selected[path] = file
  }
  const budget = { visits: 0 }
  const prior = Object.keys(python).length
    ? await (await import('./pythonAnalysis')).analyzePython({ ...input, files: python }, budget)
    : { nodes: [], edges: [], diagnostics: [], summary: { ...input.snapshot, analyzed_files: 0,
      node_count: 0, edge_count: 0, diagnostic_count: 0, supported_relationships: [] } }
  if (!Object.keys(scripts).length) return prior
  return (await import('./scriptAnalysis')).analyzeScript({ ...input, files: scripts }, budget, prior)
}

self.onmessage = async (event: MessageEvent<ImportedSnapshot>) => {
  try { self.postMessage({ analysis: await analyze(event.data) }) }
  catch (error) { self.postMessage({ error: error instanceof Error ? error.message : 'Browser analysis failed.' }) }
}
