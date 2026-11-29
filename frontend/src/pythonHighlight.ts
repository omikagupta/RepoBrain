type TokenKind = 'keyword' | 'comment' | 'number' | 'string'
interface Fragment { offset: number; text: string; kind?: TokenKind }

function closingQuote(text: string, delimiter: string, start: number) {
  for (let i = start; i <= text.length - delimiter.length; i++) {
    if (text[i] === '\\') i++
    else if (text.startsWith(delimiter, i)) return i + delimiter.length
  }
  return null
}

export function highlightPython(lines: readonly string[]): Fragment[][] {
  const tokens = /"""|'''|#[^\r\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:and|as|assert|async|await|break|case|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|match|None|nonlocal|not|or|pass|raise|return|True|try|while|with|yield)\b|\b\d+(?:\.\d+)?\b/g
  let delimiter: string | null = null
  return lines.map((text) => {
    const result: Fragment[] = []
    let offset = 0
    function append(end: number, kind?: TokenKind) {
      if (end > offset) result.push({ offset, text: text.slice(offset, end), kind })
      offset = end
    }
    if (delimiter) {
      const end = closingQuote(text, delimiter, 0)
      append(end ?? text.length, 'string')
      if (end === null) return result
      delimiter = null
    }
    while (offset < text.length) {
      tokens.lastIndex = offset
      const match = tokens.exec(text)
      if (!match) break
      append(match.index)
      const value = match[0]
      if (value === '"""' || value === "'''") {
        const end = closingQuote(text, value, offset + 3)
        append(end ?? text.length, 'string')
        if (end === null) delimiter = value
      } else {
        const kind = value.startsWith('#') ? 'comment' : /^['"]/.test(value) ? 'string' : /^\d/.test(value) ? 'number' : 'keyword'
        append(offset + value.length, kind)
      }
    }
    append(text.length)
    return result
  })
}
