import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ProactiveCopilot from '../../src/components/ProactiveCopilot'
import type { AlertItem, EventClass } from '../../src/types'

const alert = (uid: number, at_s: number, headline: string, cls: EventClass = 'REINFORCES_KNOWN'): AlertItem =>
  ({ uid, at_s, headline, body: `${headline} body`, class: cls, concept_id: 'c1', highlight_nodes: [], highlight_edges: [] })

function setup(over: Partial<Parameters<typeof ProactiveCopilot>[0]> = {}) {
  const props = {
    alerts: [] as AlertItem[], slot: null, queue: [] as number[], muted: false, onMute: vi.fn(), onAlertClick: vi.fn(),
    speakingUid: null, onReplay: vi.fn(), lang: 'en', onLang: vi.fn(), onTranslate: vi.fn(), translating: false,
    translations: {}, canTranslate: true, onNext: vi.fn(), onDismiss: vi.fn(), onClear: vi.fn(), onStop: vi.fn(), ...over,
  }
  render(<ProactiveCopilot {...props} />)
  return props
}
const slotBox = () => screen.getByRole('region', { name: 'Copilot alert' })
const history = () => screen.getByRole('region', { name: 'Earlier alerts' })

describe('ProactiveCopilot alert slot', () => {
  it('shows a placeholder before any alert and no Clear all', () => {
    setup()
    expect(within(slotBox()).getByText(/Alerts appear here, one at a time/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clear all' })).not.toBeInTheDocument()
  })

  it('shows exactly the slot alert, with its trigger icon (name on hover) and how many wait', () => {
    const alerts = [alert(3, 300, 'Third'), alert(2, 200, 'Second'), alert(1, 100, 'First', 'LEGACY_SUPERSEDED')]
    setup({ alerts, slot: { uid: 1, done: false }, queue: [2, 3], speakingUid: 1 })
    const box = within(slotBox())
    expect(box.getByText('First')).toBeInTheDocument()
    expect(box.queryByText(/Legacy superseded/)).not.toBeInTheDocument()   // the icon only; its name on hover
    expect(box.getByRole('img', { name: 'Legacy superseded' })).toHaveTextContent('⚠')
    expect(box.getByText(/1:40 · 🔊 speaking/)).toBeInTheDocument()
    expect(box.getByRole('button', { name: /Next ›\s*\+2 waiting/ })).toBeInTheDocument()
    // waiting alerts are neither in the slot nor in history yet
    expect(screen.queryByText('Second')).not.toBeInTheDocument()
    expect(within(history()).getByText(/Alerts move here/)).toBeInTheDocument()
  })

  it('labels a muted alert', () => {
    const alerts = [alert(1, 10, 'One')]
    setup({ alerts, slot: { uid: 1, done: false }, muted: true })
    expect(within(slotBox()).getByText(/0:10 · muted/)).toBeInTheDocument()
  })

  it('history is everything else, sorted by talk time', () => {
    const alerts = [alert(4, 400, 'Late'), alert(3, 50, 'Early'), alert(2, 200, 'Middle'), alert(1, 5, 'Now showing')]
    setup({ alerts, slot: { uid: 1, done: true } })
    const rows = within(history()).getAllByRole('button', { name: /Late|Early|Middle/ })
    expect(rows.map(r => r.textContent)).toEqual([expect.stringContaining('Early'), expect.stringContaining('Middle'), expect.stringContaining('Late')])
    expect(within(slotBox()).getByText(/0:05 · said/)).toBeInTheDocument()
  })

  it('Next, ×, Clear all and Stop voice call their handlers', async () => {
    const u = userEvent.setup()
    const alerts = [alert(2, 20, 'Two'), alert(1, 10, 'One')]
    const p = setup({ alerts, slot: { uid: 1, done: false }, queue: [2] })   // one waiting, so Stop voice is active
    await u.click(screen.getByRole('button', { name: /Next ›/ }))
    expect(p.onNext).toHaveBeenCalledTimes(1)
    expect(p.onAlertClick).not.toHaveBeenCalled()
    await u.click(within(slotBox()).getByRole('button', { name: 'Remove this alert' }))
    expect(p.onDismiss).toHaveBeenCalledWith(1)
    await u.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(p.onClear).toHaveBeenCalled()
    await u.click(screen.getByRole('button', { name: /Stop voice/ }))
    expect(p.onStop).toHaveBeenCalled()
    await u.click(screen.getByRole('button', { name: /Mute voice/ }))
    expect(p.onMute).toHaveBeenCalledWith(true)
  })

  it('clicking the slot jumps to the alert', async () => {
    const u = userEvent.setup()
    const alerts = [alert(1, 10, 'One')]
    const p = setup({ alerts, slot: { uid: 1, done: false } })
    await u.click(within(slotBox()).getByText('One'))
    expect(p.onAlertClick).toHaveBeenCalledWith(alerts[0])
  })

  describe('Stop voice', () => {
    const stop = () => screen.getByRole('button', { name: /Stop voice/ })
    it('is disabled while nothing is speaking and nothing waits', () => {
      setup({ alerts: [alert(1, 10, 'One')], slot: { uid: 1, done: true }, speakingUid: null, queue: [] })
      expect(stop()).toBeDisabled()
    })
    it('is disabled with no alerts at all', () => { setup(); expect(stop()).toBeDisabled() })
    it('is active while the slot alert is speaking', async () => {
      const p = setup({ alerts: [alert(1, 10, 'One')], slot: { uid: 1, done: false }, speakingUid: 1 })
      expect(stop()).toBeEnabled()
      await userEvent.click(stop())
      expect(p.onStop).toHaveBeenCalledTimes(1)
    })
    it('is active while alerts are queued even if nothing is speaking', () => {
      setup({ alerts: [alert(1, 10, 'One'), alert(2, 20, 'Two')], slot: { uid: 1, done: true }, speakingUid: null, queue: [2] })
      expect(stop()).toBeEnabled()
    })
    it('is active while a replay from history is speaking', () => {
      setup({ alerts: [alert(1, 10, 'One'), alert(2, 20, 'Two')], slot: { uid: 1, done: true }, speakingUid: 2 })
      expect(stop()).toBeEnabled()
    })
  })
})
