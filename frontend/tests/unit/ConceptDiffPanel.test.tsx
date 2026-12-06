import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ConceptDiffPanel from '../../src/components/ConceptDiffPanel'
import graph from '../fixtures/graph.json'
import type { Concept } from '../../src/types'

const concepts = graph.concepts as unknown as Concept[]
const diff = {
  shared_foundation: 'Both are ways to store state as events.',
  differences: [{ aspect: 'Scope', a: 'Per service', b: 'Whole system' }, { aspect: 'Cost', a: 'Low', b: 'High' }],
  tradeoffs: ['Simplicity versus reach', 'Latency versus durability'],
  graph_delta: { add_nodes: [], add_edges: [] },
}
const json = (data: unknown, status = 200) => ({ ok: status < 400, status, json: async () => data }) as Response
let bodies: any[]
let reply: () => Promise<Response>
beforeEach(() => {
  bodies = []
  reply = async () => json(diff)
  globalThis.fetch = vi.fn(async (u: RequestInfo | URL, init?: RequestInit) => {
    if (String(u).endsWith('/api/concept/diff')) { bodies.push(JSON.parse(String(init?.body))); return reply() }
    throw new Error(`unmocked ${String(u)}`)
  }) as typeof fetch
})

const render_ = (onDelta = vi.fn()) => { render(<ConceptDiffPanel sessionId="s1" concepts={concepts} onDelta={onDelta} />); return onDelta }
const pick = async (u: ReturnType<typeof userEvent.setup>, a: string, b: string) => {
  await u.selectOptions(screen.getByLabelText('First idea'), a)
  await u.selectOptions(screen.getByLabelText('Second idea'), b)
}

describe('ConceptDiffPanel', () => {
  it('Compare stays disabled until both ideas are chosen', async () => {
    const u = userEvent.setup(); render_()
    expect(screen.getByRole('button', { name: 'Compare' })).toBeDisabled()
    await u.selectOptions(screen.getByLabelText('First idea'), 'c1')
    expect(screen.getByRole('button', { name: 'Compare' })).toBeDisabled()
    await u.selectOptions(screen.getByLabelText('Second idea'), 'c2')
    expect(screen.getByRole('button', { name: 'Compare' })).toBeEnabled()
  })

  it('shows a loading state while the comparison runs, then column headers, shared foundation, differences and trade-offs', async () => {
    const u = userEvent.setup()
    let release!: (r: Response) => void
    reply = () => new Promise(r => { release = r })
    render_()
    await pick(u, 'c1', 'c2')
    await u.click(screen.getByRole('button', { name: 'Compare' }))
    expect(screen.getByRole('button', { name: 'Comparing…' })).toBeDisabled()
    expect(bodies).toEqual([{ session_id: 's1', a: 'c1', b: 'c2' }])
    release(json(diff))
    await screen.findByText('Both are ways to store state as events.')
    expect(screen.getByRole('button', { name: 'Compare' })).toBeEnabled()
    expect(screen.getByText('Shared foundation')).toBeInTheDocument()
    // column headers are the two idea names
    const a = concepts.find(c => c.id === 'c1')!.label, b = concepts.find(c => c.id === 'c2')!.label
    const header = screen.getByText('Key differences').nextElementSibling!.firstElementChild as HTMLElement
    expect(within(header).getByText(a)).toBeInTheDocument()
    expect(within(header).getByText(b)).toBeInTheDocument()
    for (const t of ['Scope', 'Per service', 'Whole system', 'Cost', 'Low', 'High']) expect(screen.getByText(t)).toBeInTheDocument()
    expect(screen.getByText('Trade-offs')).toBeInTheDocument()
    expect(screen.getAllByRole('listitem').map(l => l.textContent)).toEqual(['Simplicity versus reach', 'Latency versus durability'])
  })

  it('shows an error message and keeps the form usable when the diff fails', async () => {
    const u = userEvent.setup(); reply = async () => json({}, 500)
    render_()
    await pick(u, 'c1', 'c2')
    await u.click(screen.getByRole('button', { name: 'Compare' }))
    expect(await screen.findByText(/The comparison did not run\. Something went wrong on our side/)).toBeInTheDocument()
    expect(screen.queryByText('Shared foundation')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Compare' })).toBeEnabled()
  })

  it('hides itself when the backend route is unavailable', async () => {
    const u = userEvent.setup(); reply = async () => json({}, 404)
    const { container } = render(<ConceptDiffPanel sessionId="s1" concepts={concepts} onDelta={vi.fn()} />)
    await pick(u, 'c1', 'c2')
    await u.click(screen.getByRole('button', { name: 'Compare' }))
    await vi.waitFor(() => expect(container).toBeEmptyDOMElement())
  })

  it('new related ideas from the result are reported to the map', async () => {
    const u = userEvent.setup()
    const delta = { add_nodes: [{ id: 'n1' }], add_edges: [] }
    reply = async () => json({ ...diff, graph_delta: delta })
    const onDelta = render_()
    await pick(u, 'c1', 'c2')
    await u.click(screen.getByRole('button', { name: 'Compare' }))
    await screen.findByText(/Added 1 related idea to the full map/)
    expect(onDelta).toHaveBeenCalledWith(delta)
  })
})
