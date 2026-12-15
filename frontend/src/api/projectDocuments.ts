import { sourceLines } from './validation'

export const documentLimits = { files: 8, fileBytes: 32 * 1024, totalBytes: 128 * 1024 }
export type ProjectDocument = { text: string; sha256: string }
export type DocumentationFailure = 'rate-limit' | 'network' | 'http'
export const documentationWarnings = {
  'rate-limit': 'GitHub rate limit reached while loading documentation.',
  network: 'The GitHub connection was interrupted while loading documentation.',
  http: 'GitHub could not load the requested documentation.',
} satisfies Record<DocumentationFailure, string>
export type ProjectDocuments = {
  commitSha: string
  files: Record<string, ProjectDocument>
  unavailable?: DocumentationFailure
}

export function documentPriority(path: string) {
  if (/^readme(?:\.(?:md|markdown|rst|txt))?$/i.test(path)) return 0
  if (/^(?:\.github\/)?contributing(?:\.(?:md|markdown|rst|txt))?$/i.test(path)) return 1
  return ['package.json', 'pyproject.toml', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'CMakeLists.txt'].includes(path) ? 2 : -1
}

export function validProjectDocuments(value: ProjectDocuments, commitSha: string) {
  if (!value || value.commitSha !== commitSha || !value.files || typeof value.files !== 'object' || Array.isArray(value.files)) return false
  const files = Object.entries(value.files)
  if (value.unavailable !== undefined &&
    (!['rate-limit', 'network', 'http'].includes(value.unavailable) || files.length !== 0)) return false
  if (files.length > documentLimits.files) return false
  const encoder = new TextEncoder()
  let bytes = 0
  for (const [path, file] of files) {
    if (documentPriority(path) < 0 || typeof file?.text !== 'string' ||
      file.text.length > documentLimits.fileBytes || !/^[a-f0-9]{64}$/.test(file.sha256)) return false
    const length = encoder.encode(file.text).length
    if (length > documentLimits.fileBytes) return false
    bytes += length
  }
  return bytes <= documentLimits.totalBytes
}

export async function documentHashMatches(file: ProjectDocument) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(file.text))
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
  return hash === file.sha256
}

export function orderedDocuments(documents?: ProjectDocuments) {
  return Object.entries(documents?.files ?? {}).sort(([left], [right]) =>
    documentPriority(left) - documentPriority(right) || (left < right ? -1 : left === right ? 0 : 1))
}

// Exclude Markdown constructs that can hide or recontextualize text.
function visibleLines(text: string) {
  let fence = ''
  let comment = false
  return sourceLines(text).map((line, index) => {
    const value = line.trim()
    const marker = /^(~{3,}|\x60{3,})(.*)$/.exec(value)
    const htmlComment = comment || value.includes('<!--')
    if (!fence && htmlComment) comment = !value.slice(comment ? 0 : value.indexOf('<!--') + 4).includes('-->')
    if (!htmlComment && marker) {
      if (!fence) fence = marker[1]
      else if (!marker[2] && marker[1].startsWith(fence)) fence = ''
    }
    const indentedCode = /^(?: {4}|\t)/.test(line)
    return { line: index + 1, value: htmlComment || marker || fence || indentedCode ? '' : value }
  })
}

const safeExcerpt = (value: string) => /^[\p{L}\p{N}]/u.test(value) && value.length >= 12 && value.length <= 280 &&
  !/[<>{}[\]\x60|\\]/.test(value) && !/(?:https?:|www\.|javascript:|data:)/i.test(value)

export function documentationEvidence(documents: ProjectDocuments | undefined, sourcePaths: string[]) {
  const entries = orderedDocuments(documents)
  const readme = entries.find(([path]) => documentPriority(path) === 0)
  let purpose: { path: string; line: number; text: string } | undefined
  const folders = [...new Set(sourcePaths.filter(path => path.includes('/')).map(path => path.split('/')[0]))].sort()
  const descriptions = new Map<string, { path: string; line: number; text: string }>()
  if (readme) {
    const [path, file] = readme
    let introductory = true
    let structure = false
    for (const { line, value } of visibleLines(file.text)) {
      if (/^#{2,6}\s/.test(value)) {
        introductory = /^#{2,6}\s+(?:about(?: this project)?|overview|intro(?:duction)?|what is .+)\s*#*$/i.test(value)
        structure = /^#{2,6}\s+(?:(?:repository|project|directory|folder) (?:structure|layout)|structure)\s*#*$/i.test(value)
        continue
      }
      const plain = value.replace(/^>\s*/, '').replace(/\*\*(.*?)\*\*|^_([^_]+)_/g, (_, bold, italic) => bold ?? italic)
      const text = /^(.*?[.!?])\s+/.exec(plain)?.[1] ?? plain
      if (!purpose && introductory && line <= 100 && safeExcerpt(text) &&
        /(?:^| )(?:is|are|provides?|helps?|implements?|allows?|enables?|builds?|parses?|parsers?|libraries|library|toolkits?|frameworks?)(?:\b)/i.test(text)) {
        purpose = { path, line, text }
      }
      const folder = structure && /^[-*]\s+\x60([a-z\d_.-]+)\/?\x60\s+[-:–—]\s+(.+)$/i.exec(value)
      if (folder && folders.includes(folder[1]) && !descriptions.has(folder[1]) && safeExcerpt(folder[2]))
        descriptions.set(folder[1], { path, line, text: folder[2] })
    }
  }

  const technologies: { name: string; path: string; declaration: string; line?: number }[] = []
  const packageFile = documents?.files['package.json']
  if (packageFile) {
    try {
      const packageData = JSON.parse(packageFile.text.replace(/^\uFEFF/, ''))
      for (const section of ['dependencies', 'devDependencies'] as const) {
        const dependencies: unknown = packageData?.[section]
        if (!dependencies || typeof dependencies !== 'object' || Array.isArray(dependencies)) continue
        const fields = dependencies as Record<string, unknown>
        for (const [key, name] of [['react', 'React'], ['vue', 'Vue'], ['next', 'Next.js'], ['vite', 'Vite']] as const) {
          if (Object.hasOwn(fields, key) && typeof fields[key] === 'string')
            technologies.push({ name, path: 'package.json', declaration: section + '.' + key })
        }
      }
    } catch { /* Malformed JSON supplies no technology evidence. */ }
  }
  const pyproject = documents?.files['pyproject.toml']
  if (pyproject) {
    // Recognize a single simple build-system declaration, without evaluating TOML.
    const lines = sourceLines(pyproject.text)
    const sections = lines.flatMap((line, i) => /^\s*\[build-system\]\s*(?:#.*)?$/.test(line) ? [i] : [])
    if (sections.length === 1) {
      const section = sections[0]
      const end = lines.findIndex((line, i) => i > section && /^\s*\[/.test(line))
      const fields = lines.slice(section + 1, end < 0 ? undefined : end)
        .flatMap((line, index) => /^\s*build-backend\s*=/.test(line) ? [{ line, index }] : [])
      // Triple quotes can place apparent headers inside multiline TOML strings.
      if (fields.length === 1 && !/"""|'''/.test(lines.slice(0, section + fields[0].index + 2).join('\n'))) {
        const match = /^\s*build-backend\s*=\s*(["'])(flit_core\.buildapi|setuptools\.build_meta|hatchling\.build)\1\s*(?:#.*)?$/.exec(fields[0].line)
        if (match) technologies.push({ name: match[2].split('.')[0], path: 'pyproject.toml',
          line: section + fields[0].index + 2, declaration: '[build-system].build-backend = ' + match[2] })
      }
    }
  }
  return { readme: readme?.[0], purpose, technologies, folders: folders.map(name => ({
    name, path: sourcePaths.find(path => path.startsWith(name + '/'))!, description: descriptions.get(name),
  })) }
}
