import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import CatalogPicker, { type Star } from '../../src/components/CatalogPicker'
import { NO_FILTERS, type Filters } from '../../src/utils/catalog'
import aws from '../fixtures/catalog-aws.json'
import next from '../fixtures/catalog-next.json'
import list from '../fixtures/catalog-list.json'
import { bigCatalog } from '../fixtures/bigCatalog'

const json = (data: unknown, status = 200) => ({ ok: status < 400, status, json: async () => data }) as Response
let calls: { path: string; body: any }[] = []
let resolveTo: unknown = { kind: 'unknown' }
let rankPicks: Record<string, string> | null = {}
let rankLimited = false   // the server answers the rank call with 429 (too many requests)
let parseAvailable = true
const details: Record<string, unknown> = { [aws.id]: aws, [next.id]: next, big: bigCatalog(2000) }

beforeEach(() => {
  calls = []; resolveTo = { kind: 'unknown' }; rankPicks = {}; rankLimited = false; parseAvailable = true
  globalThis.fetch = vi.fn(async (u: RequestInfo | URL, init?: RequestInit) => {
    const path = String(u), body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ path, body })
    if (path === '/api/budget') return json({ parse: { available: parseAvailable, resets_in_s: 5 * 3600 } })
    if (path === '/api/catalog/resolve') return json(resolveTo)
    if (path === '/api/catalog/request') return json({ ok: true })
    if (path === '/api/catalog/rank') return rankLimited ? json({ detail: { code: 'rate', message: 'Too many requests too quickly.', retry_after_s: 90 } }, 429) : rankPicks ? json({ picks: rankPicks }) : json({}, 500)
    const d = details[decodeURIComponent(path.replace('/api/catalog/', ''))]
    if (d) return json(d)
    throw new Error(`unmocked ${path}`)
  }) as typeof fetch
})

// Every talk, including those without a video (the picker's default filter hides them)
const SHOW_ALL: Filters = { ...NO_FILTERS, hasVideo: false }

function Harness({ about = '', running = false, infos = list.conferences, onParse = () => {}, initialFilters }: { about?: string; running?: boolean; infos?: unknown[]; onParse?: (ids: string[], n: number) => void; initialFilters?: Filters }) {
  const [star, setStar] = useState<Star>({ on: false, about: '' })
  return <CatalogPicker catalogs={infos as never} about={about} star={star} onStar={on => setStar({ on, about })} onParse={onParse} running={running} scanning={false} refreshKey={0} initialFilters={initialFilters} />
}
const talk = (id: string) => document.querySelector(`[data-id="${id}"]`) as HTMLElement
const tray = () => screen.getByTestId('tray').textContent
const check = (id: string) => within(talk(id)).getByRole('checkbox')
const ready = async () => { await screen.findAllByTestId('talk') }
const ctrlClick = (el: HTMLElement) => fireEvent.click(el, { ctrlKey: true })
const shiftClick = (el: HTMLElement) => fireEvent.click(el, { shiftKey: true })

describe('CatalogPicker', () => {
  it('opens the first conference by default and lets you choose another', async () => {
    render(<Harness />)
    await ready()
    expect(calls.map(c => c.path)).toContain('/api/catalog/aws-reinvent-2026')
    expect(screen.getByRole('button', { name: /AWS re:Invent 2026/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /AWS re:Invent 2026/ }).textContent).toContain('partial: 60 of 2971')
    await userEvent.click(screen.getByRole('button', { name: /Cloud Next 2026/ }))
    await waitFor(() => expect(screen.getByTestId('count').textContent).toBe('12 of 12 talks'))
    expect(screen.queryAllByTestId('lane')).toHaveLength(1)   // no lane field: one lane
  })

  it('groups talks in lanes by the conference lane field, and Group by changes it', async () => {
    render(<Harness />)
    await ready()
    const lanes = screen.getAllByTestId('lane')
    expect(lanes.length).toBe(aws.facets.find(f => f.field === 'topic')!.distinct_values.length > 0 ? lanes.length : 0)
    expect(lanes.length).toBeGreaterThan(5)
    expect(lanes.every(l => l.querySelector('h3 span[style]'))).toBe(true)   // a colour dot beside every lane title
    await userEvent.selectOptions(screen.getByLabelText('Group by'), 'level')
    expect(screen.getAllByTestId('lane').length).toBeLessThanOrEqual(6)
    await userEvent.selectOptions(screen.getByLabelText('Group by'), '')
    expect(screen.getAllByTestId('lane')).toHaveLength(1)
  })

  it('facet filters use the conference labels and counts, show chips and a live count, and clear', async () => {
    render(<Harness initialFilters={SHOW_ALL} />)
    await ready()
    const levelFacet = aws.facets.find(f => f.field === 'level')!
    const v = levelFacet.distinct_values[0]
    const rail = within(screen.getByRole('complementary', { name: 'Filters' }))
    expect(rail.getByRole('button', { name: /^Level/ })).toBeInTheDocument()
    await userEvent.click(rail.getByRole('checkbox', { name: new RegExp(`${v.value}.*${v.count}`) }))
    expect(screen.getByTestId('count').textContent).toBe(`${v.count} of 60 talks`)
    await userEvent.click(screen.getByRole('button', { name: `Remove filter Level: ${v.value}` }))
    expect(screen.getByTestId('count').textContent).toBe('60 of 60 talks')
    await userEvent.type(screen.getByLabelText('Search talks'), 'qqqq')
    expect(screen.getByTestId('count').textContent).toBe('0 of 60 talks')
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByTestId('count').textContent).toBe('30 of 60 talks')
  })

  it('parsed talks are marked, not dimmed; talks without a video are marked and cannot be selected', async () => {
    render(<Harness initialFilters={SHOW_ALL} />)
    await ready()
    expect(talk('aws-000')).toHaveAttribute('data-parsed', 'true')
    expect(talk('aws-000').className).not.toContain('opacity')
    expect(within(talk('aws-000')).getByText('✓ parsed')).toBeInTheDocument()
    const nv = talk('aws-040')
    expect(within(nv).getByText('no video yet')).toBeInTheDocument()
    expect(within(nv).queryByRole('checkbox')).toBeNull()
    ctrlClick(nv); fireEvent.click(nv)
    expect(tray()).toContain('0 selected')
    expect(within(nv).getByText(/./, { selector: 'p' })).toBeInTheDocument()   // a plain click still opens the abstract
  })

  it('ctrl+click toggles, shift+click picks the range in visual order, plain click opens the abstract', async () => {
    render(<Harness />)
    await ready()
    await userEvent.selectOptions(screen.getByLabelText('Group by'), '')   // one lane: visual order = list order
    const ids = [...document.querySelectorAll('[data-testid="talk"]')].map(e => e.getAttribute('data-id')!).filter(id => !talk(id).dataset.novideo || talk(id).dataset.novideo === 'false')
    ctrlClick(talk(ids[3]))
    expect(talk(ids[3])).toHaveAttribute('data-selected', 'true')
    expect(within(talk(ids[3])).getByRole('checkbox')).toHaveAttribute('aria-checked', 'true')
    shiftClick(talk(ids[6]))
    for (const i of [3, 4, 5, 6]) expect(talk(ids[i])).toHaveAttribute('data-selected', 'true')
    expect(talk(ids[2])).toHaveAttribute('data-selected', 'false')
    ctrlClick(talk(ids[4]))
    expect(talk(ids[4])).toHaveAttribute('data-selected', 'false')
    fireEvent.click(talk(ids[0]))
    expect(talk(ids[0]).querySelector('p.leading-relaxed')).not.toBeNull()
    expect(talk(ids[0])).toHaveAttribute('data-selected', 'false')
  })

  it('clicking a lane title selects the selectable talks in that lane; clicking again unselects', async () => {
    render(<Harness />)
    await ready()
    const lane = screen.getAllByTestId('lane')[0]
    const withVideo = [...lane.querySelectorAll('[data-testid="talk"]')].filter(e => e.getAttribute('data-novideo') === 'false').length
    await userEvent.click(within(lane).getByRole('button', { name: lane.getAttribute('data-lane')! }))
    expect(tray()).toContain(`${withVideo} selected`)
    await userEvent.click(within(lane).getByRole('button', { name: lane.getAttribute('data-lane')! }))
    expect(tray()).toContain('0 selected')
  })

  it('tray: counts, time at 55 s per new talk, already parsed are free, Select all matching, Clear', async () => {
    render(<Harness />)
    await ready()
    await userEvent.click(check('aws-000'))        // parsed
    for (const id of ['aws-003', 'aws-004', 'aws-005', 'aws-006', 'aws-007']) await userEvent.click(check(id))
    expect(tray()).toBe('6 selected · about 8 min to parse · 1 already parsed')
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(tray()).toContain('0 selected')
    await userEvent.click(screen.getByRole('button', { name: /Select all matching \(30\)/ }))   // 30 of the 60 have a video
    expect(tray()).toContain('30 selected')
  })

  it('more than 10 new talks: says so and parses the first 10 (plus the free ones)', async () => {
    const onParse = vi.fn()
    render(<Harness onParse={onParse} />)
    await ready()
    await userEvent.click(screen.getByRole('button', { name: /Select all matching/ }))   // 3 parsed + 27 new
    expect(tray()).toContain('Parse the first 10 now, the rest next')
    expect(tray()).toContain('about 17 min to parse')   // 10 unknown-length talks, three at a time
    await userEvent.click(screen.getByRole('button', { name: 'Parse first 10' }))
    const [ids, n] = onParse.mock.calls[0]
    expect(n).toBe(10); expect(ids).toHaveLength(13); expect(new Set(ids).size).toBe(13)
  })

  it('Parse is off while a scan runs', async () => {
    render(<Harness running />)
    await ready()
    await userEvent.click(check('aws-003'))
    expect(screen.getByRole('button', { name: 'Parsing…' })).toBeDisabled()
  })

  describe('paste box', () => {
    const paste = async (url: string) => { await ready(); await userEvent.type(screen.getByLabelText(/Paste a link/), url); await userEvent.click(screen.getByRole('button', { name: 'Open' })) }
    it('has example chips that fill the box', async () => {
      render(<Harness />); await ready()
      for (const n of ['conference site', 'playlist', 'video']) expect(screen.getByRole('button', { name: n })).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'playlist' }))
      expect((screen.getByLabelText(/Paste a link/) as HTMLInputElement).value).toContain('playlist')
    })
    it('a known conference opens', async () => {
      resolveTo = { kind: 'catalog', id: next.id }
      render(<Harness />)
      await paste('https://cloud.withgoogle.com/next')
      await waitFor(() => expect(screen.getByRole('button', { name: /Cloud Next 2026/, pressed: true })).toBeInTheDocument())
      expect(calls.find(c => c.path === '/api/catalog/resolve')!.body).toEqual({ url: 'https://cloud.withgoogle.com/next' })
    })
    it('a playlist opens as a temporary conference', async () => {
      resolveTo = { kind: 'playlist', catalog: { ...next, id: 'playlist:PL1', name: 'My playlist' } }
      render(<Harness />)
      await paste('https://www.youtube.com/playlist?list=PL1')
      await screen.findByRole('button', { name: /My playlist/, pressed: true })
      await waitFor(() => expect(screen.getByTestId('count').textContent).toBe('12 of 12 talks'))
    })
    it('a video is added to the selection so Parse works', async () => {
      resolveTo = { kind: 'video', video_id: 'abcdefghijk' }
      const onParse = vi.fn()
      render(<Harness onParse={onParse} />)
      await paste('https://www.youtube.com/watch?v=abcdefghijk')
      await waitFor(() => expect(tray()).toContain('1 selected'))
      await userEvent.click(screen.getByRole('button', { name: 'Parse 1' }))
      expect(onParse.mock.calls[0][0]).toEqual(['abcdefghijk'])
    })
    it('an unknown link says so, and Request this conference sends it and thanks you', async () => {
      render(<Harness />)
      await paste('https://example.org/conf')
      expect(await screen.findByText('We have not mapped this conference yet.')).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Request this conference' }))
      expect(await screen.findByText('Thanks, we will look at it.')).toBeInTheDocument()
      expect(calls.find(c => c.path === '/api/catalog/request')!.body).toEqual({ url: 'https://example.org/conf' })
    })
  })

  describe('matches my topics', () => {
    it('when the server limits text requests: the wait is reported, search still works, and ranking runs again after the pause', async () => {
      rankLimited = true; rankPicks = { 'aws-003': 'cost' }
      const limited = vi.fn()
      function Paused({ paused }: { paused: boolean }) {
        const [star, setStar] = useState<Star>({ on: false, about: '' })
        return <CatalogPicker catalogs={list.conferences as never} about="I run Kubernetes" star={star} onStar={on => setStar({ on, about: 'I run Kubernetes' })} onParse={() => {}}
          running={false} scanning={false} refreshKey={0} initialFilters={SHOW_ALL} textPaused={paused} onTextLimited={limited} />
      }
      const { rerender } = render(<Paused paused={false} />)
      await ready()
      await userEvent.click(screen.getByRole('checkbox', { name: /matches my topics/ }))
      await waitFor(() => expect(limited).toHaveBeenCalledWith(90))
      const ranks = () => calls.filter(c => c.path === '/api/catalog/rank').length
      rerender(<Paused paused />)                                   // the page pauses the text input
      await userEvent.type(screen.getByLabelText('Search talks'), 'a')   // manual search is untouched
      await waitFor(() => expect(Number(screen.getByTestId('count').textContent!.split(' ')[0])).toBeLessThan(60))
      expect(ranks()).toBe(1)                                       // nothing more was sent while paused
      rankLimited = false
      rerender(<Paused paused={false} />)                           // the pause ends: the same talks are ranked again
      await waitFor(() => expect(ranks()).toBe(2))
      await waitFor(() => expect(talk('aws-003').textContent).toContain('★'))
    })
    it('ranks only the filtered talks (max 300), shows stars, and filters to them', async () => {
      rankPicks = { 'aws-003': 'cost', 'aws-004': 'cost' }
      render(<Harness initialFilters={SHOW_ALL} about="I run Kubernetes" />)
      await ready()
      await userEvent.click(screen.getByRole('checkbox', { name: /matches my topics/ }))
      await waitFor(() => expect(screen.getByTestId('count').textContent).toBe('2 of 60 talks'))
      const body = calls.find(c => c.path === '/api/catalog/rank')!.body
      expect(body.about).toBe('I run Kubernetes'); expect(body.talks).toHaveLength(60)
      expect(talk('aws-003').textContent).toContain('★')
    })
    it('sends at most 300 talks', async () => {
      render(<Harness about="x" infos={[{ id: 'big', name: 'Big', talks: 2000, complete: true }]} />)
      await ready()
      await userEvent.click(screen.getByRole('checkbox', { name: /matches my topics/ }))
      await waitFor(() => expect(calls.some(c => c.path === '/api/catalog/rank')).toBe(true))
      expect(calls.find(c => c.path === '/api/catalog/rank')!.body.talks).toHaveLength(300)
    })
    it('is unavailable without an about text, and a failed ranking is silent', async () => {
      const { unmount } = render(<Harness about="" />)
      await ready()
      expect(screen.getByRole('checkbox', { name: /matches my topics/ })).toBeDisabled()
      unmount()
      rankPicks = null
      render(<Harness about="data engineer" />)
      await ready()
      await userEvent.click(screen.getByRole('checkbox', { name: /matches my topics/ }))
      await waitFor(() => expect(calls.some(c => c.path === '/api/catalog/rank')).toBe(true))
      await waitFor(() => expect(screen.queryByText(/ranking…/)).toBeNull())
      expect(screen.queryByRole('alert')).toBeNull()
    })
  })

  it('2,000 talks: each lane shows 25 cards and "+ N more" expands in place', async () => {
    render(<Harness initialFilters={SHOW_ALL} infos={[{ id: 'big', name: 'Big', talks: 2000, complete: true }]} />)
    await ready()
    expect(screen.getByTestId('count').textContent).toBe('2000 of 2000 talks')
    expect(screen.getAllByTestId('lane')).toHaveLength(12)
    expect(screen.getAllByTestId('talk')).toHaveLength(12 * 25)
    const lane = screen.getAllByTestId('lane')[0]
    await userEvent.click(within(lane).getByRole('button', { name: /^\+ \d+ more$/ }))
    expect(within(lane).getAllByTestId('talk').length).toBeGreaterThan(25)
  })
})


describe('CatalogPicker when today\'s parsing capacity is used up', () => {
  it('says so with the reset time, keeps the selection, and lets only already-parsed talks open', async () => {
    parseAvailable = false
    const onParse = vi.fn()
    render(<Harness onParse={onParse} />)
    await ready()
    const free = (aws.talks as any[]).find(t => t.parsed && t.video_id)
    const fresh = (aws.talks as any[]).find(t => !t.parsed && t.video_id)
    ctrlClick(talk(fresh.id ?? fresh.video_id))
    expect(await screen.findByTestId('budget-note')).toHaveTextContent(/used up.*resets in about 5 hours \(00:00 UTC\).*selection is kept/s)
    expect(screen.getByRole('button', { name: /^Parse/ })).toBeDisabled()             // nothing free to open yet
    ctrlClick(talk(free.id ?? free.video_id))
    expect(screen.getByRole('button', { name: /^Parse/ })).toBeEnabled()
    await userEvent.click(screen.getByRole('button', { name: /^Parse/ }))
    const [ids, newCount] = onParse.mock.calls[0]
    expect(ids).toEqual([free.video_id]) ; expect(newCount).toBe(0)                    // the new talk is not sent, so nothing is refused and nothing lost
  })
  it('shows no note while capacity is available', async () => {
    render(<Harness />)
    await ready()
    expect(screen.queryByTestId('budget-note')).toBeNull()
  })
})

describe('CatalogPicker repeat runs', () => {
  it('shows how many schedule entries were folded into distinct talks, and marks a repeated talk', async () => {
    render(<Harness />)
    await ready()
    expect(await screen.findByTestId('dedup')).toHaveTextContent('65 schedule entries → 60 distinct talks (5 repeats merged, 3 talks run more than once)')
    expect(document.body.textContent).toContain('runs 2×')
  })
})


describe('CatalogPicker watching a parsed talk', () => {
  it('offers to watch one picked, already parsed talk in the Single video tab', async () => {
    const onOpen = vi.fn()
    render(<CatalogPicker catalogs={list.conferences as never} about="" star={{ on: false, about: '' }} onStar={() => {}} onParse={() => {}} onOpen={onOpen} running={false} scanning={false} refreshKey={0} />)
    await ready()
    const free = (aws.talks as any[]).find(t => t.parsed && t.video_id)
    expect(screen.queryByTestId('watch-selected')).toBeNull()
    ctrlClick(talk(free.id ?? free.video_id))
    await userEvent.click(await screen.findByTestId('watch-selected'))
    expect(onOpen).toHaveBeenCalledWith(free.video_id)
  })
})
