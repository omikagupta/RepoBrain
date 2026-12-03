export function questionDraft(snapshot: string, subject: string) {
  const question = `What role does ${subject} play in this repository?`.slice(0, 256)
  return `/snapshots/${snapshot}/answers?` + new URLSearchParams({ draft: question })
}

export function graphFile(snapshot: string, path: string) {
  return `/snapshots/${snapshot}/graph?` + new URLSearchParams({ file: path })
}
