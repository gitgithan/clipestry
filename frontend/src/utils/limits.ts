/** The plain-words message the server sent with a refusal ({detail: {code, message}}), or null when the response has none. */
export function limitMessage(data: unknown): string | null {
  const d = (data as { detail?: unknown } | null)?.detail
  if (d && typeof d === 'object' && typeof (d as { message?: unknown }).message === 'string') return (d as { message: string }).message
  return null
}

/**
 * One clear sentence-set for any failed call: what did not happen, why, and what to do. `failed` says what did not happen ("Parsing did not start.").
 * The server's own message wins, because it names the exact limit or field; otherwise the reason comes from the kind of failure.
 */
export function explain(r: { status: number; data: unknown }, failed: string, opts: { unused?: boolean } = {}): string {
  const typed = limitMessage(r.data)
  if (typed) return `${failed} ${typed}`
  const unused = opts.unused ? ' Nothing was used.' : ''
  if (r.status === 0) return `${failed} We could not reach the server, so check your internet connection and try again.${unused}`
  if (r.status === 404) return `${failed} We could not find it. It may have been renamed or removed.${unused}`
  if (r.status >= 500) return `${failed} Something went wrong on our side, not with what you did (error ${r.status}). Try again in a moment, and tell us with the Feedback button if it keeps happening.`
  return `${failed} The request was refused (error ${r.status}). Try again, and tell us with the Feedback button if it keeps happening.${unused}`
}

/** "in about 5 hours" / "in about 40 minutes": when a daily limit starts again. */
export function resetPhrase(seconds: number): string {
  return seconds >= 5400 ? `in about ${Math.round(seconds / 3600)} hours` : `in about ${Math.max(1, Math.round(seconds / 60))} minutes`
}

/** A failed talk's reason in plain words (the job error text is technical). */
export function parseFailReason(error: string | null | undefined): string {
  const e = (error ?? '').toLowerCase()
  if (!e) return 'Parsing did not finish. Select the talk and press Parse to try again.'
  if (e.includes('fell back to fixture') || e.includes('fixture')) return 'Gemini could not read this video just now (it may be private, blocked in our region, or Gemini was busy). Try again later.'
  if (e.includes('private') || e.includes('unavailable')) return 'This video is private or unavailable on YouTube, so it cannot be parsed.'
  if (e.includes('timeout') || e.includes('timed out')) return 'Reading this video took too long and was stopped. Try again, or pick a shorter talk.'
  if (e.includes('quota') || e.includes('429') || e.includes('rate')) return 'Gemini is busy or over its quota right now. Try again in a few minutes.'
  return `Parsing did not finish (${(error ?? '').slice(0, 120)}). Select the talk and press Parse to try again.`
}
