import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import NowCard from '../../src/components/NowCard'
import MiniMap from '../../src/components/MiniMap'
import graphJson from '../fixtures/graph.json'
import type { Graph } from '../../src/types'

const graph = graphJson as unknown as Graph
const byId = (id: string) => graph.concepts.find(c => c.id === id)!
const nowProps = { graph, knowledge: {}, analogy: null, analogyLoading: false, onBrowse: vi.fn(), onExplain: vi.fn() }

describe('NowCard', () => {
  it('asks you to press play when nothing is being discussed', () => {
    render(<NowCard {...nowProps} concept={null} />)
    expect(screen.getByText(/Press play/)).toBeInTheDocument()
  })

  it('shows the idea, its time, and Before → Now when the talk replaces something', () => {
    render(<NowCard {...nowProps} concept={byId('c3')} />)
    expect(screen.getByRole('heading', { name: 'Amazon Bedrock' })).toBeInTheDocument()
    expect(screen.getByText(/SERVICE · 2:30/)).toBeInTheDocument()
    // one line: the old name struck through in the superseded red → the new name; the words are on hover
    const old = screen.getByText('Hand-built model hosting')
    expect(old.tagName).toBe('S')
    expect(old.className).toContain('text-warn')
    expect(old.closest('p')!.getAttribute('title')).toMatch(/^Before: Hand-built model hosting\nNow: Amazon Bedrock/)
    expect(screen.queryByText(/From:/)).not.toBeInTheDocument()
  })

  it('shows the From line when the idea has sources, and no Before → Now without a replacement', async () => {
    const onSources = vi.fn()
    render(<NowCard {...nowProps} concept={byId('c2')} onSources={onSources} />)
    expect(screen.queryByTitle(/^Before:/)).not.toBeInTheDocument()
    const from = screen.getByRole('button', { name: /From: Event Sourcing Paper/ })
    await userEvent.click(from)
    expect(onSources).toHaveBeenCalled()
  })

  it('shows your mark, previous/next ideas and the analogy', async () => {
    const onBrowse = vi.fn()
    render(<NowCard {...nowProps} onBrowse={onBrowse} concept={byId('c3')} knowledge={{ c3: 'want' }}
      analogy={{ concept_id: 'c3', anchor_concept_id: 'c2', anchor_label: 'Kafka', text: 'Like a managed broker.' }} />)
    expect(screen.getByText('★ YOU WANTED')).toBeInTheDocument()
    expect(screen.getByText(/In your terms, like Kafka:/)).toBeInTheDocument()
    expect(screen.getByText(/Like a managed broker\./)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Agent Guardrails ›/ }))
    expect(onBrowse).toHaveBeenCalledWith(byId('c4'))
    await userEvent.click(screen.getByRole('button', { name: /‹ Event Sourcing/ }))
    expect(onBrowse).toHaveBeenCalledWith(byId('c2'))
  })

  it('offers to explain when no analogy is loaded', async () => {
    const onExplain = vi.fn()
    render(<NowCard {...nowProps} onExplain={onExplain} concept={byId('c4')} />)
    await userEvent.click(screen.getByRole('button', { name: /Explain this in terms I know/ }))
    expect(onExplain).toHaveBeenCalledWith(byId('c4'))
  })
})

describe('MiniMap: Around this idea', () => {
  const mm = { concepts: graph.concepts, edges: graph.edges, knowledge: {}, follow: true, onFollow: vi.fn(), onPick: vi.fn(), onFull: vi.fn() }
  const row = (label: RegExp) => {
    const region = screen.getByRole('region', { name: 'Around this idea' })
    const head = within(region).getByText(label)
    return head.nextElementSibling as HTMLElement
  }

  it('Builds on = the foundations of this idea (and plain links that come up earlier); Leads to = ideas built on it (and later plain links)', () => {
    render(<MiniMap {...mm} center={byId('c3')} />)
    const builds = within(row(/BUILDS ON/)).getAllByRole('button').map(b => b.textContent)
    const leads = within(row(/LEADS TO/)).getAllByRole('button').map(b => b.textContent)
    expect(builds.sort()).toEqual(['Event Sourcing', 'Serverless Basics'])
    expect(leads.sort()).toEqual(['Agent Guardrails', 'Trainium Chips'])
  })

  it('says so when nothing is earlier or later', () => {
    render(<MiniMap {...mm} center={byId('c1')} />)
    expect(screen.getByText('nothing earlier')).toBeInTheDocument()
    expect(within(row(/LEADS TO/)).getByRole('button', { name: /Amazon Bedrock/ })).toBeInTheDocument()
  })

  it('clicking a linked idea picks it; Follow the talk toggles', async () => {
    const onPick = vi.fn(), onFollow = vi.fn()
    render(<MiniMap {...mm} onPick={onPick} onFollow={onFollow} center={byId('c3')} />)
    await userEvent.click(screen.getByRole('button', { name: /Trainium Chips/ }))
    expect(onPick).toHaveBeenCalledWith(byId('c5'))
    await userEvent.click(screen.getByRole('button', { name: /Follow the talk/ }))
    expect(onFollow).toHaveBeenCalledWith(false)
  })
})

describe('MiniMap: conceptual order', () => {
  it('uses the direction of builds-on links, not the order of the talk', () => {
    const cs = [{ id: 'x', label: 'Thesis stated first', start_s: 5 }, { id: 'y', label: 'Mechanism', start_s: 300 }] as never[]
    const edges = [{ id: 'e', source: 'x', target: 'y', relation: 'BUILDS_ON' }] as never[]   // the thesis (said first) builds on the mechanism
    render(<MiniMap concepts={cs} edges={edges} knowledge={{}} follow onFollow={vi.fn()} onPick={vi.fn()} onFull={vi.fn()} center={cs[0]} />)
    const region = screen.getByRole('region', { name: 'Around this idea' })
    expect(within(within(region).getByText(/BUILDS ON/).nextElementSibling as HTMLElement).getByRole('button').textContent).toContain('Mechanism')
  })
})
