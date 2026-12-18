import { documentPriority, orderedDocuments, validProjectDocuments, type ProjectDocuments } from './projectDocuments'
import { sourceLines } from './validation'

const headings: Record<string, readonly string[]> = {
  Installation: ['installation', 'install', 'installing', 'installation and usage'],
  Prerequisites: ['requirements', 'prerequisites', 'system requirements'],
  'Local development': ['local development', 'development', 'development setup', 'setting up a development environment'],
  Running: ['running', 'running the project', 'running locally', 'run locally'],
  Testing: ['testing', 'running tests', 'run tests', 'test suite'],
  Contributing: ['contributing', 'contributions', 'how to contribute', 'getting involved', 'contribution workflow'],
  'Proposing changes': ['proposing changes', 'reporting issues', 'submitting changes'],
  'Pull requests': ['pull requests', 'submitting a pull request', 'opening a pull request'],
  'Code style': ['code style', 'coding style', 'coding standards', 'style guide'],
}
const contributionTopics = new Set(['Contributing', 'Proposing changes', 'Pull requests', 'Code style'])
const maxPerGroup = 6

type Span = { start: number; end: number }
export type GuidanceEntry = {
  title: string
  path: string
  heading: number
  excerpt?: Span & { text: string }
  command?: Span
}
type GuidanceSection = GuidanceEntry & { contribution: boolean }

function headingLabel(line: string) {
  const heading = /^ {0,3}(#{1,6})\s+(.+?)\s*$/.exec(line)
  if (heading) return { level: heading[1].length, label: heading[2].replace(/\s+#+$/, '')
    .replace(/<a name="[a-z\d-]+"><\/a>$/i, '').trim().toLowerCase() }
}

const commandStart = /^\s*(?:npm|npx|pnpm|yarn|pip\d*|pipx|uv|python\d*|pytest|make|cmake|cargo|go|mvn|gradle|docker|git|node|deno|bun|bash|sh|pwsh|powershell|cd|chmod|chown|rm|rmdir|del|eval)\b/

function plainProse(line: string) {
  return /^ {0,3}[\p{L}\p{N}]/u.test(line) && line.length <= 240 &&
    !commandStart.test(line) &&
    !/[<>[\]\x60$\\|;&\u202a-\u202e\u2066-\u2069]/.test(line) &&
    !/(?:https?:|www\.|javascript:|data:)/i.test(line) &&
    !/\b(?:sudo|doas|curl|wget|bash|sh|powershell|chmod|chown|rm|rmdir|del|eval|token|password|secret|credential|api.key)\b|\b(?:pip|npm|uv|apt|brew|yarn|pnpm|docker|git|python)\s+(?:install|add|run|exec|clone|push|reset|-m)\b/i.test(line)
}

function sections(path: string, text: string, contributing: boolean) {
  const result: GuidanceSection[] = []
  const lines = sourceLines(text)
  let current: GuidanceSection | undefined
  let block: { marker: string; start: number } | undefined
  let comment = false
  let htmlTag: string | undefined
  let contributionLevel = 0
  let excerptClosed = false
  let skipParagraph = false
  for (const [index, line] of lines.entries()) {
    const number = index + 1
    const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line)
    if (block) {
      if (marker && marker[1].startsWith(block.marker) && !marker[2].trim()) {
        if (current && !current.command && number > block.start) current.command = { start: block.start, end: number - 1 }
        block = undefined
      }
      continue
    }
    if (comment || line.includes('<!--')) {
      comment = !line.slice(comment ? 0 : line.indexOf('<!--') + 4).includes('-->')
      continue
    }
    if (htmlTag) {
      if (line.toLowerCase().includes('</' + htmlTag + '>')) htmlTag = undefined
      continue
    }
    const tag = /^\s*<(script|style|pre|textarea|div|table|details|blockquote|iframe|section|form|object|template|svg|math|xmp|noscript)\b/i.exec(line)?.[1]?.toLowerCase()
    if (tag) {
      if (!line.toLowerCase().includes('</' + tag + '>')) htmlTag = tag
      continue
    }
    if (marker) {
      block = { marker: marker[1], start: number + 1 }
      if (current?.excerpt) excerptClosed = true
      continue
    }

    const heading = headingLabel(line)
    if (heading) {
      if (contributionLevel >= heading.level) contributionLevel = 0
      const title = Object.entries(headings).find(([, names]) => names.includes(heading.label))?.[0]
      if (title && contributionTopics.has(title) && !contributionLevel) contributionLevel = heading.level
      current = title ? { title, path, heading: number, contribution: contributing || !!contributionLevel } : undefined
      excerptClosed = false
      skipParagraph = false
      if (current) result.push(current)
      continue
    }
    if (!current) continue
    if (!line.trim()) {
      skipParagraph = false
      excerptClosed = !!current.excerpt
      continue
    }
    if (commandStart.test(line) || /^(?: {4}|\t)\S/.test(line) || /[\x60<>]|\b(?:sudo|curl|wget|password|credential|token)\b/i.test(line)) {
      current.command ??= { start: number, end: number }
    }
    if (excerptClosed) continue
    if (!plainProse(line)) {
      // Avoid quoting a continuation after an omitted command or link.
      current.excerpt = undefined
      skipParagraph = true
      continue
    }
    if (skipParagraph) continue
    const excerpt = current.excerpt
    if (!excerpt) current.excerpt = { start: number, end: number, text: line }
    else if (number === excerpt.end + 1 && number - excerpt.start < 3 && excerpt.text.length + line.length < 360)
      current.excerpt = { start: excerpt.start, end: number, text: excerpt.text + '\n' + line }
    else excerptClosed = true
  }
  return result
}

export function projectGuidance(documents: ProjectDocuments | undefined, commit: string) {
  if (!documents || documents.unavailable || !validProjectDocuments(documents, commit)) return undefined
  const entries = orderedDocuments(documents).filter(([path]) => [0, 1].includes(documentPriority(path)))
  const found = entries.flatMap(([path, file]) => sections(path, file.text, documentPriority(path) === 1))
  const setup = found.filter(item => !item.contribution)
  const contribution = found.filter(item => item.contribution).sort((left, right) =>
    Number(documentPriority(right.path) === 1) - Number(documentPriority(left.path) === 1))
  return {
    documents: entries.map(([path]) => path),
    setup: setup.slice(0, maxPerGroup),
    contribution: contribution.slice(0, maxPerGroup),
    truncated: setup.length > maxPerGroup || contribution.length > maxPerGroup,
  }
}
