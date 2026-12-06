import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SourcesPanel from '../../src/components/SourcesPanel'
import graph from '../fixtures/graph.json'
import type { Graph } from '../../src/types'

const g = (over: Partial<Graph> = {}) => ({ ...graph, ...over }) as unknown as Graph

describe('SourcesPanel', () => {
  it('lists each lineage source with its title as a link to its url, and its kind and year', () => {
    const lineage = [
      { id: 'l1', concept_id: 'c2', kind: 'RESEARCH_PAPER', title: 'Event Sourcing Paper', url: 'https://example.org/paper', year: 2005, at_s: 70 },
      { id: 'l2', concept_id: 'c1', kind: 'ENGINEERING_BLOG', title: 'Serverless at Scale', url: 'https://example.org/blog', at_s: 20 },
    ]
    render(<SourcesPanel graph={g({ lineage })} onSeek={vi.fn()} />)
    expect(screen.getByText(/Where the ideas came from · 2/)).toBeInTheDocument()
    const paper = screen.getByRole('link', { name: 'Event Sourcing Paper' })
    expect(paper).toHaveAttribute('href', 'https://example.org/paper')
    expect(paper).toHaveAttribute('target', '_blank')
    expect(paper).toHaveAttribute('rel', expect.stringContaining('noopener'))
    expect(screen.getByRole('link', { name: 'Serverless at Scale' })).toHaveAttribute('href', 'https://example.org/blog')
    expect(screen.getByText('Paper · 2005')).toBeInTheDocument()
    expect(screen.getByText('Blog')).toBeInTheDocument()
    // sorted by time in the talk: the blog (0:20) comes before the paper (1:10)
    const links = screen.getAllByRole('link').map(a => a.textContent)
    expect(links).toEqual(['Serverless at Scale', 'Event Sourcing Paper'])
  })

  it('shows a title without a link when the url is missing or not http(s)', () => {
    const lineage = [
      { id: 'l1', concept_id: 'c2', kind: 'OSS_PROJECT', title: 'No Url Project', at_s: 5 },
      { id: 'l2', concept_id: 'c2', kind: 'OSS_PROJECT', title: 'Bad Scheme', url: 'javascript:alert(1)', at_s: 6 },
    ]
    render(<SourcesPanel graph={g({ lineage })} onSeek={vi.fn()} />)
    expect(screen.getByText('No Url Project')).toBeInTheDocument()
    expect(screen.getByText('Bad Scheme')).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('jump buttons seek to the source and to the replaced thing, with the concept id', async () => {
    const u = userEvent.setup(); const onSeek = vi.fn()
    render(<SourcesPanel graph={g()} onSeek={onSeek} />)
    await u.click(screen.getByRole('button', { name: 'jump to 1:10' }))
    expect(onSeek).toHaveBeenCalledWith(70, 'c2')
    await u.click(screen.getByRole('button', { name: 'jump to 2:40' }))
    expect(onSeek).toHaveBeenCalledWith(160, 'c3')
    expect(screen.getByText('Hand-built model hosting')).toBeInTheDocument()
    expect(screen.getByText('Now managed')).toBeInTheDocument()
  })

  it('empty state: says nothing was found, with zero counts and no jump buttons or disclaimers', () => {
    render(<SourcesPanel graph={g({ lineage: [], supersedes: [] })} onSeek={vi.fn()} />)
    expect(screen.getByText(/Where the ideas came from · 0/)).toBeInTheDocument()
    expect(screen.getByText('No earlier papers, blogs or projects found for this talk.')).toBeInTheDocument()
    expect(screen.getByText(/What this talk replaces · 0/)).toBeInTheDocument()
    expect(screen.getByText('Nothing marked as superseded.')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByText(/not independently verified/)).not.toBeInTheDocument()
  })

  it('explains why the video was matched, with the match percent, and notes', () => {
    render(<SourcesPanel graph={g({ match: { score: 0.9, reasons: ['Same title'] }, notes: ['Check the speaker'] } as Partial<Graph>)} onSeek={vi.fn()} />)
    const d = screen.getByText(/Why this video was matched to the talk · match 90%/).closest('details')!
    expect(within(d).getByText('Same title')).toBeInTheDocument()
    expect(within(d).getByText('Check the speaker')).toBeInTheDocument()
  })
})
