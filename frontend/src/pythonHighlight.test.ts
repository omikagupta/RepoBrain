import { describe, expect, it } from 'vitest'
import { highlightPython } from './pythonHighlight'

describe('Python highlighting', () => {
  it('preserves text and resumes tokenizing after a multiline string', () => {
    const lines = ['def parse():', '    """Example', '    return # inside the string', '    """; return 42 # comment', '']
    const result = highlightPython(lines)
    expect(result.map((line) => line.map(({ text }) => text).join(''))).toEqual(lines)
    expect(result[2]).toEqual([{ offset: 0, text: lines[2], kind: 'string' }])
    expect(result[3].filter(({ kind }) => kind).map(({ kind }) => kind)).toEqual(['string', 'keyword', 'number', 'comment'])
  })

  it('ignores escaped delimiters and recognizes triple single quotes', () => {
    const result = highlightPython(["r'''hello", String.raw`\'''`, "still text''' # outside"])
    expect(result[1]).toHaveLength(1)
    expect(result[1][0].kind).toBe('string')
    expect(result[2].at(-1)?.kind).toBe('comment')
  })
})
