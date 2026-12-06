import type { AlertItem } from '../types'

/** The alert in the slot; done once its voice has finished (or was stopped), so the next alert may take its place. */
export interface Slot { uid: number; done: boolean }

/** The copilot's alerts: one in a fixed slot, the rest waiting in a queue ("+N waiting") or in history. */
export interface SlotState {
  alerts: AlertItem[]                  // newest first, at most MAX_ALERTS; history is every alert not in the slot or queue
  items: Record<number, AlertItem>     // every alert still known, by uid (a queued alert may have dropped off `alerts`)
  slot: Slot | null
  queue: number[]                      // uids waiting for the slot, oldest first
}

export type SlotAction =
  | { type: 'fire'; item: AlertItem; now: boolean }  // a new alert; `now` = the viewer asked for it (Next trigger, a dot)
  | { type: 'spoken'; uid: number }                  // the voice finished this alert on its own
  | { type: 'next' }                                 // Next: the next waiting alert takes the slot now
  | { type: 'dismiss'; uid: number }                 // ×
  | { type: 'clear' }                                // Clear all
  | { type: 'stop' }                                 // Stop voice: drop the waiting alerts, the slot alert counts as said
  | { type: 'leaveSaid' }                            // after a jump, an alert already said leaves the slot
  | { type: 'reset' }                                // a new talk was opened

export const MAX_ALERTS = 40
export const emptySlot: SlotState = { alerts: [], items: {}, slot: null, queue: [] }

/** Move the slot on: the next queued alert takes it, or the slot keeps the last alert (marked done) if none waits. */
function advance(s: SlotState, keepCurrent: boolean): SlotState {
  const [n, ...rest] = s.queue
  if (n !== undefined && s.items[n]) return { ...s, queue: rest, slot: { uid: n, done: false } }
  return { ...s, slot: keepCurrent && s.slot ? { uid: s.slot.uid, done: true } : null }
}

export function slotReducer(s: SlotState, a: SlotAction): SlotState {
  switch (a.type) {
    case 'fire': {
      const next = { ...s, alerts: [a.item, ...s.alerts].slice(0, MAX_ALERTS), items: { ...s.items, [a.item.uid]: a.item } }
      // An empty or finished slot takes the new alert; an alert you asked for takes it at once (the old one goes to history).
      if (!s.slot || s.slot.done || a.now) return { ...next, slot: { uid: a.item.uid, done: false } }
      return { ...next, queue: [...s.queue, a.item.uid] }
    }
    case 'spoken': return s.slot?.uid === a.uid ? advance(s, true) : s
    case 'next': return advance(s, false)
    case 'dismiss': {
      const items = { ...s.items }; delete items[a.uid]
      const next = { ...s, alerts: s.alerts.filter(x => x.uid !== a.uid), items }
      return s.slot?.uid === a.uid ? advance(next, false) : { ...next, queue: s.queue.filter(x => x !== a.uid) }
    }
    case 'clear': return emptySlot
    case 'stop': return { ...s, queue: [], slot: s.slot ? { uid: s.slot.uid, done: true } : null }
    case 'leaveSaid': return s.slot?.done ? { ...s, slot: null } : s
    case 'reset': return { ...s, alerts: [], slot: null, queue: [] }
  }
}

/** The alert that just took the slot (and should now be voiced), if this transition put a new one there. */
export function shownBy(prev: SlotState, next: SlotState): AlertItem | null {
  const s = next.slot
  if (!s || s.done || prev.slot?.uid === s.uid) return null
  return next.items[s.uid] ?? null
}
