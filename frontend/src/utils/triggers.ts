import type { EventClass } from '../types'
import { LOOM } from '../theme'

/** The four kinds of moment the copilot speaks up. One name, icon and colour, used by the timeline lanes, alerts, sound buttons and legend. */
export const TRIGGERS: Record<EventClass, { name: string; icon: string; color: string; when: string }> = {
  REINFORCES_KNOWN: { name: 'Familiar ground', icon: '✓', color: LOOM.known, when: 'the talk reaches a topic you marked ✓ know' },
  WANT_TO_LEARN_HIT: { name: 'You wanted this', icon: '★', color: LOOM.want, when: 'the talk reaches a topic you marked ★ want to learn' },
  UPDATES_PRIOR_BELIEF: { name: 'Where it came from', icon: '📚', color: LOOM.violet, when: 'a paper, blog or open-source project behind an idea is mentioned' },
  LEGACY_SUPERSEDED: { name: 'Legacy superseded', icon: '⚠', color: LOOM.warn, when: 'the talk replaces an older tool or pattern' },
}
export const TRIGGER_ORDER: EventClass[] = ['REINFORCES_KNOWN', 'WANT_TO_LEARN_HIT', 'UPDATES_PRIOR_BELIEF', 'LEGACY_SUPERSEDED']
