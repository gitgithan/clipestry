import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import ConferencePanel from '../../src/components/ConferencePanel'
import conf from '../fixtures/conference.json'
import type { KState } from '../../src/types'

const json = (data: unknown, status = 200) => ({ ok: status < 400, status, json: async () => data }) as Response

beforeEach(() => {
  globalThis.fetch = vi.fn(async (u: RequestInfo | URL) => {
    const p = String(u)
    if (p.endsWith('/api/conference/status')) return json(conf.status)
    if (p.endsWith('/api/conference/concepts')) return json(conf.pool)
    if (p.endsWith('/api/conference/candidates')) return json(conf.candidates)
    throw new Error(`unmocked ${p}`)
  }) as typeof fetch
})

function Harness({ initial = {} as Record<string, KState> }) {
  const [marks, setMarks] = useState(initial)
  const setMark = (k: string, s: KState) => setMarks(m => { const n = { ...m }; if (s === 'neutral') delete n[k]; else n[k] = s; return n })
  return <ConferencePanel conf={marks} setMark={setMark} why={{}} about="" setAbout={() => {}} onSuggest={async () => 0} onOpen={() => {}} onUnavailable={() => {}} />
}
const card = (title: string) => {
  const t = screen.getAllByText(title).find(e => e.closest('div.border-t'))!
  return t.closest('div.border-t') as HTMLElement
}

describe('ConferencePanel', () => {
  it('ranks talks by the topics you want and says how many each covers', async () => {
    render(<Harness initial={{ 'amazon bedrock': 'want', 'agent guardrails': 'want', 'event sourcing': 'known' }} />)
    await screen.findByText('Talks ranked for you')
    const keynote = card('Agents Keynote')
    const counts = within(keynote).getByTitle('Covers 2 things you want, 1 you know')   // full words on hover
    expect(counts.textContent).toBe('★ 2 · ✓ 1')
    expect(within(card('Short Bedrock Demo')).getByTitle('Covers 1 thing you want, 1 you know').textContent).toBe('★ 1 · ✓ 1')
    // the keynote is ranked first
    expect(within(keynote).getByText('#1')).toBeInTheDocument()
    // marked chips show on the card; unmarked ones are folded away behind "+N other topics"
    expect(within(keynote).getByText('Amazon Bedrock')).toBeInTheDocument()
    expect(within(keynote).queryByText('Trainium Chips')).not.toBeInTheDocument()
    const more = within(keynote).getByRole('button', { name: '+1 other topic in this talk' })
    await userEvent.click(more)
    expect(within(keynote).getByText('Trainium Chips')).toBeInTheDocument()
    await userEvent.click(within(keynote).getByRole('button', { name: 'Hide the other topics' }))
    expect(within(keynote).queryByText('Trainium Chips')).not.toBeInTheDocument()
  })

  it('"See all N topics" toggles the full list', async () => {
    render(<Harness />)
    const btn = await screen.findByRole('button', { name: 'See all 5 topics' })
    expect(screen.queryByText(/Every topic in the 2 scanned talks/)).not.toBeInTheDocument()
    await userEvent.click(btn)
    expect(screen.getByText(/Every topic in the 2 scanned talks/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Hide all topics' }))
    expect(screen.queryByText(/Every topic in the 2 scanned talks/)).not.toBeInTheDocument()
  })

  it('changing a mark on one card updates every card with that topic', async () => {
    render(<Harness initial={{ 'amazon bedrock': 'want' }} />)
    await screen.findByText('Talks ranked for you')
    const chipIn = (title: string) => within(card(title)).getByText('Amazon Bedrock').closest('span.inline-flex') as HTMLElement
    expect(within(chipIn('Short Bedrock Demo')).getByTitle(/want to learn/)).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(within(chipIn('Agents Keynote')).getByTitle('I know this'))
    await waitFor(() => expect(within(chipIn('Short Bedrock Demo')).getByTitle(/I know this/)).toHaveAttribute('aria-pressed', 'true'))
    expect(within(card('Agents Keynote')).getByTitle('Covers 0 things you want, 1 you know').textContent).toBe('✓ 1')
  })

  it('shows durations under 90 s in seconds, longer ones in minutes', async () => {
    render(<Harness />)
    await screen.findByText('Short Bedrock Demo', { selector: 'span.block' })
    expect(screen.getAllByText('45 s').length).toBeGreaterThan(0)
    expect(screen.getAllByText('50 min').length).toBeGreaterThan(0)
  })

  it('offers to leave out the new talks and scan only the free ones', async () => {
    render(<Harness />)
    const leave = await screen.findByRole('button', { name: /leave out the 1 new/ })
    expect(screen.getByRole('button', { name: 'Scan 3 selected talks' })).toBeEnabled()
    await userEvent.click(leave)
    expect(screen.getByRole('button', { name: 'Scan 2 selected talks' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /leave out the/ })).not.toBeInTheDocument()
  })

  describe('very long videos', () => {
    const withDuration = (d: number) => {
      const cands = { videos: conf.candidates.videos.map(v => v.video_id === 'v3' ? { ...v, duration_s: d } : v) }
      const prev = globalThis.fetch
      globalThis.fetch = vi.fn(async (u: RequestInfo | URL, ...r: any[]) => String(u).endsWith('/api/conference/candidates') ? json(cands) : (prev as any)(u, ...r)) as typeof fetch
    }
    const warning = /a very long video is selected and will take a long time/

    it('warns when a talk over 3 hours is selected', async () => {
      withDuration(4 * 3600)
      render(<Harness />)
      expect(await screen.findByText(warning)).toBeInTheDocument()
    })

    it('does not warn at exactly 3 hours or for ordinary talks', async () => {
      withDuration(3 * 3600)
      render(<Harness />)
      await screen.findByRole('button', { name: 'Scan 3 selected talks' })
      expect(screen.queryByText(warning)).not.toBeInTheDocument()
    })

    it('the warning goes away when the long talk is deselected', async () => {
      withDuration(4 * 3600)
      render(<Harness />)
      await screen.findByText(warning)
      await userEvent.click(screen.getByRole('checkbox', { name: /New Talk on Chips/ }))
      expect(screen.queryByText(warning)).not.toBeInTheDocument()
    })
  })
})
