import type { EventClass } from '../types'

/** The four kinds of moment the copilot speaks up. One name, icon and colour, used by the timeline lanes, alerts, sound buttons and legend. */
export const TRIGGERS: Record<EventClass, { name: string; icon: string; color: string; when: string }> = {
  REINFORCES_KNOWN: { name: 'Familiar ground', icon: '✓', color: '#34d399', when: 'the talk reaches a topic you marked ✓ know' },
  WANT_TO_LEARN_HIT: { name: 'You wanted this', icon: '★', color: '#fbbf24', when: 'the talk reaches a topic you marked ★ want to learn' },
  UPDATES_PRIOR_BELIEF: { name: 'Where it came from', icon: '📚', color: '#22d3ee', when: 'a paper, blog or open-source project behind an idea is mentioned' },
  LEGACY_SUPERSEDED: { name: 'Legacy superseded', icon: '⚠', color: '#fb7185', when: 'the talk replaces an older tool or pattern' },
}
export const TRIGGER_ORDER: EventClass[] = ['REINFORCES_KNOWN', 'WANT_TO_LEARN_HIT', 'UPDATES_PRIOR_BELIEF', 'LEGACY_SUPERSEDED']
