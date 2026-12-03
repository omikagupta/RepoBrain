import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { api, ApiError } from '../api/client'
import type { Answer } from '../api/contracts'
import { AnswerPage, SearchPage } from './retrieval'

const identity = { repository: 'owner/repo', snapshot_id: 'id', commit_sha: 'c'.repeat(40) }
const hit = { ...identity, chunk_id: 'chunk', source_file_id: 'file', path: 'reader.py', start_line: 1, end_line: 1,
  text: '<script>alert(1)</script>\r\n', score: 1, rank: 1, permalink: 'javascript:alert(1)', source_sha256: '', content_sha256: '' }
const answer: Answer = {
  ...identity, question: 'read_file', retrieval: { mode: 'graph-enhanced', chunking_version: 'fixture' },
  generator: null, prompt_version: 'fixture', status: 'answered', claims: [
    { text: '<img src=x onerror=alert(1)>', kind: 'observation', citations: ['E1'] },
  ], citations: [{ ...hit, citation_id: 'E1', provenance: null }], limitations: [],
  citation_status: 'structurally_valid', retrieved_count: 1, included_evidence_count: 1,
  context_truncated: true, evidence_bytes: 10, retrieval_ms: 1, generation_ms: 2, total_ms: 3, usage: null,
}
function mount(page: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter>{page}</MemoryRouter></QueryClientProvider>)
}

it('uses the selected citation immediately and clears context for a new conversation', async () => {
  const first = vi.spyOn(api, 'answer').mockResolvedValue(answer)
  const followUp = vi.spyOn(api, 'followUp').mockResolvedValue({ ...answer, question: 'How does it work?' })
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  try {
    const user = userEvent.setup()
    mount(<AnswerPage id="id" />)
    await user.type(screen.getByLabelText('Repository question'), 'read_file')
    await user.click(screen.getByRole('button', { name: 'Ask RepoBrain' }))
    await user.click(await screen.findByRole('button', { name: 'E1' }))
    await user.click(screen.getByRole('button', { name: 'How does it work?' }))
    await user.click(screen.getByRole('button', { name: 'Ask RepoBrain' }))
    expect(await screen.findByText('How does it work?', { selector: '.answer-question' })).toBeVisible()
    expect(followUp).toHaveBeenCalledExactlyOnceWith('id', 'How does it work?', 'graph-enhanced', ['read_file'], 'reader.py', expect.any(AbortSignal))
    await user.click(screen.getByRole('button', { name: 'New conversation' }))
    expect(screen.getByRole('region', { name: 'Conversation history' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'New conversation' }))
    await user.type(screen.getByLabelText('Repository question'), 'Explain parse')
    await user.click(screen.getByRole('button', { name: 'Ask RepoBrain' }))
    expect(await screen.findByRole('heading', { name: 'Generated answer' })).toBeVisible()
    expect(first).toHaveBeenLastCalledWith('id', 'Explain parse', 'graph-enhanced', expect.any(AbortSignal))
    expect(followUp).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('region', { name: 'Conversation history' })).toBeNull()
  } finally { first.mockRestore(); followUp.mockRestore(); confirm.mockRestore() }
})

it('regenerates and edits the latest turn without appending it and resolves historical citations', async () => {
  const first = vi.spyOn(api, 'answer').mockResolvedValue(answer)
  const followUp = vi.spyOn(api, 'followUp').mockImplementation(async (_id, question) => ({
    ...answer, question, citations: [{ ...answer.citations[0], path: 'latest.py' }],
  }))
  try {
    const user = userEvent.setup()
    const client = new QueryClient()
    const page = (id: string) => <QueryClientProvider client={client}><MemoryRouter><AnswerPage id={id} /></MemoryRouter></QueryClientProvider>
    const view = render(page('id'))
    const input = screen.getByLabelText('Repository question')
    await user.type(input, 'read_file')
    await user.click(screen.getByRole('button', { name: 'Ask RepoBrain' }))
    await user.click(await screen.findByRole('button', { name: 'E1' }))
    await user.click(screen.getByRole('button', { name: 'How does it work?' }))
    await user.selectOptions(screen.getByLabelText('Retrieval mode'), 'hybrid')
    await user.click(screen.getByRole('button', { name: 'Ask RepoBrain' }))
    await screen.findByRole('button', { name: 'Regenerate answer' })
    const historical = screen.getByRole('region', { name: 'Conversation history' })
    await user.click(within(historical).getByRole('button', { name: 'E1' }))
    expect(screen.getByRole('link', { name: 'Open in Source Explorer' })).toHaveAttribute('href', '/snapshots/id/source?path=reader.py&line=1')
    await user.click(screen.getByRole('button', { name: 'Remove reference' }))
    await user.selectOptions(screen.getByLabelText('Retrieval mode'), 'vector')
    await user.click(screen.getByRole('button', { name: 'Regenerate answer' }))
    expect(followUp).toHaveBeenLastCalledWith('id', 'How does it work?', 'hybrid', ['read_file'], 'reader.py', expect.any(AbortSignal))
    await user.click(await screen.findByRole('button', { name: 'Edit latest question' }))
    await user.clear(input)
    await user.type(input, 'Where is it called?')
    await user.click(screen.getByRole('button', { name: 'Remove reference' }))
    await user.click(screen.getByRole('button', { name: 'Resubmit question' }))
    expect(followUp).toHaveBeenLastCalledWith('id', 'Where is it called?', 'hybrid', ['read_file'], null, expect.any(AbortSignal))
    expect(within(historical).getAllByRole('region', { name: 'Previous answer' })).toHaveLength(1)
    view.rerender(page('other'))
    expect(screen.queryByRole('region', { name: 'Conversation history' })).toBeNull()
    await user.type(screen.getByLabelText('Repository question'), 'Explain parser')
    await user.click(screen.getByRole('button', { name: 'Ask RepoBrain' }))
    expect(first).toHaveBeenLastCalledWith('other', 'Explain parser', 'graph-enhanced', expect.any(AbortSignal))
  } finally { first.mockRestore(); followUp.mockRestore() }
})

it('renders ranked mode-specific results and treats source as text', async () => {
  const second = { ...hit, chunk_id: 'second', path: 'other.py', rank: 2, text: 'return value\n' }
  const search = vi.spyOn(api, 'search').mockResolvedValue({ ...identity, query: 'read_file', chunking_version: 'fixture', results: [hit, second] })
  try {
    const user = userEvent.setup()
    const view = mount(<SearchPage id="id" />)
    await user.selectOptions(screen.getByLabelText('Retrieval mode'), 'vector')
    await user.type(screen.getByLabelText('Search query'), 'read_file')
    await user.click(screen.getByRole('button', { name: 'Search' }))
    expect(await screen.findByText('Cosine similarity')).toBeInTheDocument()
    expect(screen.getByText('#1')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Evidence inspector' })).toHaveTextContent('<script>alert(1)</script>')
    expect(view.container.querySelector('script')).toBeNull()
    expect(screen.queryByRole('link', { name: 'GitHub' })).toBeNull()
    expect(search).toHaveBeenCalledWith('id', 'vector', 'read_file', 10, expect.any(AbortSignal))
    const other = screen.getByRole('button', { name: /other\.py/ })
    screen.getByRole('button', { name: /reader\.py/ }).focus()
    await user.keyboard('{ArrowDown}')
    expect(other).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(other).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('region', { name: 'Evidence inspector' })).toHaveTextContent('return value')
    expect(screen.getByRole('link', { name: 'Open in source explorer' })).toHaveAttribute('href', '/snapshots/id/source?path=other.py&line=1')
  } finally { search.mockRestore() }
})

it('opens a validated citation and renders untrusted generated text literally', async () => {
  const service = vi.spyOn(api, 'answer').mockResolvedValue(answer)
  try {
    const user = userEvent.setup()
    const view = mount(<AnswerPage id="id" />)
    await user.type(screen.getByLabelText('Repository question'), 'read_file')
    await user.click(screen.getByRole('button', { name: 'Ask RepoBrain' }))
    await user.click(await screen.findByRole('button', { name: 'E1' }))
    expect(screen.getByRole('region', { name: 'Evidence inspector' })).toHaveTextContent('reader.py')
    expect(screen.getByText(answer.claims[0].text)).toBeInTheDocument()
    expect(view.container.querySelector('img')).toBeNull()
    expect(screen.queryByText(/Input tokens/)).toBeNull()
  } finally { service.mockRestore() }
})

it('preserves history when follow-up generation fails and retries only on request', async () => {
  const service = vi.spyOn(api, 'answer').mockResolvedValue({
    ...answer, status: 'insufficient_evidence', claims: [], citations: [], limitations: ['No relevant evidence.'],
  })
  const followUp = vi.spyOn(api, 'followUp')
    .mockRejectedValueOnce(new ApiError(503, 'generation_unavailable', 'req', 'Configure generation.'))
    .mockResolvedValueOnce({ ...answer, question: 'How does it work?' })
  try {
    const user = userEvent.setup()
    mount(<AnswerPage id="id" />)
    await user.type(screen.getByLabelText('Repository question'), 'read_file')
    const submit = screen.getByRole('button', { name: 'Ask RepoBrain' })
    await user.click(submit)
    expect(await screen.findByRole('heading', { name: 'Insufficient evidence' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'How does it work?' }))
    await user.click(submit)
    expect(await screen.findByRole('alert')).toHaveTextContent('Configure generation.')
    expect(screen.getByRole('region', { name: 'Conversation history' })).toHaveTextContent('read_file')
    expect(followUp).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Retry answer' }))
    expect(await screen.findByRole('heading', { name: 'Generated answer' })).toBeInTheDocument()
    expect(followUp).toHaveBeenLastCalledWith('id', 'How does it work?', 'graph-enhanced', ['read_file'], null, expect.any(AbortSignal))
    expect(service).toHaveBeenCalledTimes(1)
  } finally { service.mockRestore(); followUp.mockRestore() }
})
