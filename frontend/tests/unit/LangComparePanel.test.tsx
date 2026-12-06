import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import LangComparePanel from '../../src/components/LangComparePanel'
import cmp from '../fixtures/compare.json'

const json = (data: unknown, status = 200) => ({ ok: status < 400, status, json: async () => data }) as Response
let knownPairs: any[] = []
let narrated: any[]
let narrateReply: () => Response
const result = (lang: string) => ({ ...cmp.result, b: { ...cmp.result.b, lang } })

beforeEach(() => {
  narrated = []; knownPairs = []
  narrateReply = () => json({ audio_url: null, text: '', lang: 'en-US' })
  globalThis.fetch = vi.fn(async (u: RequestInfo | URL, init?: RequestInit) => {
    const p = String(u), body = init?.body ? JSON.parse(String(init.body)) : {}
    if (p.endsWith('/api/pairs/find')) return json({ ...cmp.pairs, pairs: [{ ...cmp.pairs.pairs[0], lang: body.languages[0] }] })
    if (p.includes('/api/pairs/known')) return json({ pairs: knownPairs })
    if (p.endsWith('/api/compare')) return json(result(body.b_lang))
    if (p.endsWith('/api/narrate')) { narrated.push(body); return narrateReply() }
    throw new Error(`unmocked ${p}`)
  }) as typeof fetch
})
afterEach(() => { vi.unstubAllGlobals(); delete (window as any).speechSynthesis })

async function open(langBtn?: string) {
  const u = userEvent.setup()
  render(<LangComparePanel defaultVideoId="vidAAAAAAA1" defaultTitle="Building Agents on AWS" onUnavailable={() => {}} />)
  if (langBtn) await u.click(screen.getByRole('button', { name: langBtn }))
  await u.click(screen.getByRole('button', { name: /^Find .* versions$/ }))
  await u.click(await screen.findByRole('button', { name: /Compare with the English talk/ }))
  await screen.findByRole('heading', { name: /ideas in both/ })
  return u
}
const section = (label: string) => screen.getByText(label).closest('section') as HTMLElement

describe('LangComparePanel result details', () => {
  it('slide density bars are labelled EN and 中文, each on one line, with the values', async () => {
    await open()
    const dens = within(section('Slide density'))
    const labels = dens.getAllByText('中文').filter(l => l.tagName === 'SPAN')   // the visual-style line names it in a <b>
    expect(labels).toHaveLength(3)   // one per bar group
    expect(dens.getAllByText('EN').filter(l => l.tagName === 'SPAN')).toHaveLength(3)
    for (const l of labels) {
      expect(l).toHaveClass('whitespace-nowrap')      // never wraps onto a second line
      expect(l.textContent).toBe('中文')
    }
    expect(dens.getByText('Slides per minute')).toBeInTheDocument()
    expect(dens.getByText('Words per slide')).toBeInTheDocument()
    expect(dens.getByText('Text-heavy slides')).toBeInTheDocument()
    expect(dens.getByText('60%')).toBeInTheDocument()   // text-heavy, other language
    expect(dens.getByText('20%')).toBeInTheDocument()
    expect(dens.getByText('Big visuals')).toBeInTheDocument()
    expect(dens.getByText('Dense text')).toBeInTheDocument()
  })

  it('names the other language 日本語 in the bars when Japanese is chosen', async () => {
    await open('日本語')
    const dens = within(section('Slide density'))
    const spans = dens.getAllByText('日本語').filter(l => l.tagName === 'SPAN')
    expect(spans).toHaveLength(3)
    for (const l of spans) expect(l).toHaveClass('whitespace-nowrap')
    expect(dens.queryByText('中文')).not.toBeInTheDocument()
    expect(dens.queryByText('ALT')).not.toBeInTheDocument()
  })

  it('shows the framing table and the takeaways list', async () => {
    await open()
    const framing = within(section('Framing differences'))
    for (const t of ['Tone', 'Builder', 'Business']) expect(framing.getByText(t)).toBeInTheDocument()
    const takeaways = within(section('Takeaways'))
    expect(takeaways.getAllByRole('listitem').map(l => l.textContent)).toEqual(['Both talks centre on agents.'])
  })
})

describe('Narrate takeaways', () => {
  it('uses the browser voice when the server gives no audio: Narrating… until the speech ends, then idle', async () => {
    let utter: any
    const speak = vi.fn((x: any) => { utter = x }), cancel = vi.fn()
    vi.stubGlobal('SpeechSynthesisUtterance', class { text: string; lang = ''; voice = null; onend: any; onerror: any; constructor(t: string) { this.text = t } })
    Object.defineProperty(window, 'speechSynthesis', { value: { speak, cancel, getVoices: () => [] }, configurable: true })
    const u = await open()
    await u.click(screen.getByRole('button', { name: 'Narrate takeaways' }))
    expect(await screen.findByRole('button', { name: 'Narrating…' })).toBeInTheDocument()
    expect(narrated).toEqual([{ session_id: 'vidAAAAAAA1', text: 'Both talks centre on agents.', lang: 'en-US' }])
    await vi.waitFor(() => expect(speak).toHaveBeenCalled())
    expect(utter.text).toBe('Both talks centre on agents.')
    utter.onend()
    expect(await screen.findByRole('button', { name: 'Narrate takeaways' })).toBeInTheDocument()
  })

  it('plays the server audio when there is some, and goes back to idle when it ends', async () => {
    narrateReply = () => json({ audio_url: '/a.mp3', text: '', lang: 'en-US' })
    const made: any[] = []
    vi.stubGlobal('Audio', class { onended: any; src: string; constructor(s: string) { this.src = s; made.push(this) } play() { return Promise.resolve() } pause() {} })
    const u = await open()
    await u.click(screen.getByRole('button', { name: 'Narrate takeaways' }))
    expect(await screen.findByRole('button', { name: 'Narrating…' })).toBeInTheDocument()
    await vi.waitFor(() => expect(made).toHaveLength(1))
    expect(made[0].src).toBe('/a.mp3')
    made[0].onended()
    expect(await screen.findByRole('button', { name: 'Narrate takeaways' })).toBeInTheDocument()
  })

  it('returns to idle at once when there is neither server audio nor browser speech', async () => {
    const u = await open()
    await u.click(screen.getByRole('button', { name: 'Narrate takeaways' }))
    expect(await screen.findByRole('button', { name: 'Narrate takeaways' })).toBeInTheDocument()
    expect(narrated).toHaveLength(1)
  })
})

it('shows pairs that are already done before Find, with the saved comparison marked', async () => {
  knownPairs = [{ ...cmp.pairs.pairs[0], lang: 'zh', compared: true }]
  render(<LangComparePanel onUnavailable={() => {}} />)
  expect(await screen.findByText('✓ Open the saved comparison')).toBeTruthy()
  expect(screen.getByText('Compared before: opens at once')).toBeTruthy()
})
