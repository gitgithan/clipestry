import { describe, expect, it } from 'vitest'
import { emptySlot, MAX_ALERTS, shownBy, slotReducer, type SlotAction, type SlotState } from './alertSlot'
import type { AlertItem } from '../types'

const item = (uid: number, at_s = uid * 10): AlertItem =>
  ({ uid, at_s, class: 'REINFORCES_KNOWN', concept_id: `c${uid}`, headline: `h${uid}`, body: '', highlight_nodes: [], highlight_edges: [] })
const run = (...actions: SlotAction[]) => actions.reduce(slotReducer, emptySlot)
const fire = (uid: number, now = false): SlotAction => ({ type: 'fire', item: item(uid), now })

describe('slotReducer', () => {
  it('the first alert takes the empty slot; later ones wait in order', () => {
    const s = run(fire(1), fire(2), fire(3))
    expect(s.slot).toEqual({ uid: 1, done: false })
    expect(s.queue).toEqual([2, 3])
    expect(s.alerts.map(a => a.uid)).toEqual([3, 2, 1])
  })

  it('an alert you ask for takes the slot at once; the waiting ones keep waiting', () => {
    const s = run(fire(1), fire(2), fire(3, true))
    expect(s.slot).toEqual({ uid: 3, done: false })
    expect(s.queue).toEqual([2])
  })

  it('when the voice finishes, the next waiting alert takes the slot; with none waiting the slot keeps it as said', () => {
    let s = run(fire(1), fire(2), { type: 'spoken', uid: 1 })
    expect(s.slot).toEqual({ uid: 2, done: false })
    expect(s.queue).toEqual([])
    s = slotReducer(s, { type: 'spoken', uid: 2 })
    expect(s.slot).toEqual({ uid: 2, done: true })
  })

  it('a finished slot is taken by the next new alert', () => {
    const s = run(fire(1), { type: 'spoken', uid: 1 }, fire(2))
    expect(s.slot).toEqual({ uid: 2, done: false })
    expect(s.queue).toEqual([])
  })

  it('ignores "spoken" for an alert no longer in the slot', () => {
    const before = run(fire(1), fire(2, true))
    expect(slotReducer(before, { type: 'spoken', uid: 1 })).toBe(before)
  })

  it('Next shows the next waiting alert, or empties the slot when none waits', () => {
    expect(run(fire(1), fire(2), { type: 'next' }).slot).toEqual({ uid: 2, done: false })
    expect(run(fire(1), { type: 'next' }).slot).toBeNull()
  })

  it('× on the slot alert removes it and moves on; × on a waiting alert only removes it', () => {
    let s = run(fire(1), fire(2), fire(3), { type: 'dismiss', uid: 1 })
    expect(s.slot).toEqual({ uid: 2, done: false })
    expect(s.alerts.map(a => a.uid)).toEqual([3, 2])
    s = slotReducer(s, { type: 'dismiss', uid: 3 })
    expect(s.queue).toEqual([])
    expect(s.slot).toEqual({ uid: 2, done: false })
    expect(s.items[3]).toBeUndefined()
  })

  it('Stop voice drops the waiting alerts (they stay in history) and marks the slot said', () => {
    const s = run(fire(1), fire(2), fire(3), { type: 'stop' })
    expect(s.queue).toEqual([])
    expect(s.slot).toEqual({ uid: 1, done: true })
    expect(s.alerts).toHaveLength(3)
  })

  it('Clear all empties everything', () => {
    expect(run(fire(1), fire(2), { type: 'clear' })).toEqual(emptySlot)
  })

  it('after a jump only an already-said alert leaves the slot', () => {
    expect(run(fire(1), { type: 'leaveSaid' }).slot).toEqual({ uid: 1, done: false })
    expect(run(fire(1), { type: 'spoken', uid: 1 }, { type: 'leaveSaid' }).slot).toBeNull()
  })

  it('a new talk resets alerts, slot and queue', () => {
    const s = run(fire(1), fire(2), { type: 'reset' })
    expect(s.alerts).toEqual([]); expect(s.slot).toBeNull(); expect(s.queue).toEqual([])
  })

  it(`keeps at most ${MAX_ALERTS} alerts`, () => {
    const s = run(...Array.from({ length: MAX_ALERTS + 5 }, (_, i) => fire(i + 1, true)))
    expect(s.alerts).toHaveLength(MAX_ALERTS)
    expect(s.alerts[0].uid).toBe(MAX_ALERTS + 5)
  })
})

describe('shownBy', () => {
  it('names the alert that just took the slot, and nothing otherwise', () => {
    const a: SlotState = run(fire(1))
    expect(shownBy(emptySlot, a)?.uid).toBe(1)
    const b = slotReducer(a, fire(2))
    expect(shownBy(a, b)).toBeNull()                                     // queued, not shown
    const c = slotReducer(b, { type: 'spoken', uid: 1 })
    expect(shownBy(b, c)?.uid).toBe(2)                                   // next took the slot
    const d = slotReducer(c, { type: 'spoken', uid: 2 })
    expect(shownBy(c, d)).toBeNull()                                     // marked said, same alert
  })
})
